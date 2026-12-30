const crypto = require('crypto');

const MAX_HP = 100;
const HOST_GRACE_MS = 10 * 60 * 1000;
const TICK_MS = 100;
const MAX_TAPS_PER_SEC = 22;

// Цільова кількість тапів на одного гравця (для автобалансу команд різного розміру)
const PACE_TAPS_PER_PLAYER = {
  short: 110,  // ~20–25 с (зручно для швидкого тесту)
  normal: 185, // ~35–42 с
  long: 280    // ~55–65 с
};

module.exports = function registerSnowball(io) {
  const rooms = Object.create(null);

  function genCode() {
    let code;
    do code = String(1000 + Math.floor(Math.random() * 9000));
    while (rooms[code]);
    return code;
  }

  function genToken() {
    return crypto.randomBytes(16).toString('hex');
  }

  function normalizeTeam(team) {
    return team === 'queen' ? 'queen' : 'santa';
  }

  function normalizePace(pace) {
    return PACE_TAPS_PER_PLAYER[pace] ? pace : 'normal';
  }

  function getCounts(room) {
    let santaCount = 0;
    let queenCount = 0;
    for (const p of room.players.values()) {
      if (!p.connected) continue;
      if (p.team === 'queen') queenCount++;
      else santaCount++;
    }
    return { santaCount, queenCount };
  }

  function clearTimers(room) {
    if (room.countdownTimer) {
      clearInterval(room.countdownTimer);
      room.countdownTimer = null;
    }
    if (room.tickTimer) {
      clearInterval(room.tickTimer);
      room.tickTimer = null;
    }
    if (room.countsTimer) {
      clearTimeout(room.countsTimer);
      room.countsTimer = null;
    }
  }

  function cleanupRoom(code) {
    const room = rooms[code];
    if (!room) return;
    clearTimers(room);
    if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
    delete rooms[code];
  }

  function scheduleCounts(room) {
    if (room.countsTimer) return;
    room.countsTimer = setTimeout(() => {
      room.countsTimer = null;
      if (!rooms[room.code]) return;
      io.to(room.code).emit('snowball:counts', getCounts(room));
    }, 150);
  }

  function resetBattleStats(room) {
    room.santaHp = MAX_HP;
    room.queenHp = MAX_HP;
    room.santaThrows = 0;
    room.queenThrows = 0;
    room.santaDelta = 0;
    room.queenDelta = 0;
    room.startedAt = 0;
    room.finishedAt = 0;
    room.winner = null;
    room.tickCount = 0;
    for (const p of room.players.values()) {
      p.throws = 0;
      p.windowStart = 0;
      p.windowCount = 0;
    }
  }

  function emitHostState(socket, room) {
    const { santaCount, queenCount } = getCounts(room);
    const elapsedSec = room.startedAt
      ? Math.max(0, Math.round(((room.finishedAt || Date.now()) - room.startedAt) / 1000))
      : 0;
    socket.emit('snowball:roomState', {
      code: room.code,
      hostToken: room.hostToken,
      phase: room.phase,
      pace: room.pace,
      santaHp: Math.max(0, room.santaHp),
      queenHp: Math.max(0, room.queenHp),
      santaCount,
      queenCount,
      santaThrows: room.santaThrows,
      queenThrows: room.queenThrows,
      elapsedSec,
      winner: room.winner
    });
  }

  function finishBattle(room) {
    clearTimers(room);
    room.phase = 'finished';
    room.finishedAt = Date.now();
    const durationSec = room.startedAt
      ? Math.max(1, Math.round((room.finishedAt - room.startedAt) / 1000))
      : 1;

    if (room.santaHp > room.queenHp) room.winner = 'santa';
    else if (room.queenHp > room.santaHp) room.winner = 'queen';
    else if (room.santaThrows > room.queenThrows) room.winner = 'santa';
    else if (room.queenThrows > room.santaThrows) room.winner = 'queen';
    else room.winner = 'draw';

    const { santaCount, queenCount } = getCounts(room);
    io.to(room.code).emit('snowball:finished', {
      winner: room.winner,
      santaHp: Math.max(0, room.santaHp),
      queenHp: Math.max(0, room.queenHp),
      santaThrows: room.santaThrows,
      queenThrows: room.queenThrows,
      santaCount,
      queenCount,
      durationSec
    });
  }

  function startBattleLoop(room) {
    clearTimers(room);
    room.phase = 'playing';
    room.startedAt = Date.now();
    room.finishedAt = 0;
    room.tickCount = 0;

    const { santaCount, queenCount } = getCounts(room);
    io.to(room.code).emit('snowball:started', {
      pace: room.pace,
      santaCount,
      queenCount
    });

    room.tickTimer = setInterval(() => {
      if (!rooms[room.code] || room.phase !== 'playing') {
        clearTimers(room);
        return;
      }

      room.tickCount++;
      const counts = getCounts(room);
      const elapsedSec = Math.max(0, Math.floor((Date.now() - room.startedAt) / 1000));
      const sDelta = room.santaDelta;
      const qDelta = room.queenDelta;
      room.santaDelta = 0;
      room.queenDelta = 0;

      if (room.hostId) {
        io.to(room.hostId).emit('snowball:tick', {
          santaHp: Math.max(0, room.santaHp),
          queenHp: Math.max(0, room.queenHp),
          santaDelta: sDelta,
          queenDelta: qDelta,
          santaThrows: room.santaThrows,
          queenThrows: room.queenThrows,
          elapsedSec,
          santaCount: counts.santaCount,
          queenCount: counts.queenCount
        });
      }

      if (room.santaHp <= 0 || room.queenHp <= 0) {
        finishBattle(room);
        return;
      }

      if (room.tickCount % 3 === 0) {
        io.to(room.code).emit('snowball:hp', {
          santaHp: Math.max(0, room.santaHp),
          queenHp: Math.max(0, room.queenHp),
          santaCount: counts.santaCount,
          queenCount: counts.queenCount
        });
      }
    }, TICK_MS);
  }

  function startCountdown(room) {
    clearTimers(room);
    resetBattleStats(room);
    room.phase = 'countdown';

    let count = 3;
    io.to(room.code).emit('snowball:countdown', { count });

    room.countdownTimer = setInterval(() => {
      if (!rooms[room.code] || room.phase !== 'countdown') {
        clearTimers(room);
        return;
      }
      count--;
      if (count > 0) {
        io.to(room.code).emit('snowball:countdown', { count });
      } else {
        startBattleLoop(room);
      }
    }, 1000);
  }

  io.on('connection', (socket) => {
    socket.on('snowball:createRoom', ({ pace } = {}) => {
      if (!socket.data.authenticated) {
        return socket.emit('snowball:error', { message: 'Потрібна авторизація ведучого.' });
      }

      if (socket.data.snowballRole === 'host' && socket.data.snowballCode) {
        cleanupRoom(socket.data.snowballCode);
      }

      const code = genCode();
      const room = {
        code,
        hostId: socket.id,
        hostToken: genToken(),
        phase: 'lobby',
        pace: normalizePace(pace),
        players: new Map(),
        santaHp: MAX_HP,
        queenHp: MAX_HP,
        santaThrows: 0,
        queenThrows: 0,
        santaDelta: 0,
        queenDelta: 0,
        startedAt: 0,
        finishedAt: 0,
        winner: null,
        tickCount: 0,
        countdownTimer: null,
        tickTimer: null,
        cleanupTimer: null,
        countsTimer: null
      };

      rooms[code] = room;
      socket.join(code);
      socket.data.snowballRole = 'host';
      socket.data.snowballCode = code;
      emitHostState(socket, room);
    });

    socket.on('snowball:resumeHost', ({ code, hostToken } = {}) => {
      if (!socket.data.authenticated) {
        return socket.emit('snowball:error', { message: 'Потрібна авторизація ведучого.' });
      }
      const roomCode = String(code || '').trim();
      const room = rooms[roomCode];
      if (!room || !hostToken || room.hostToken !== String(hostToken)) {
        return socket.emit('snowball:resumeFailed');
      }
      if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = null;
      }
      room.hostId = socket.id;
      socket.join(roomCode);
      socket.data.snowballRole = 'host';
      socket.data.snowballCode = roomCode;
      emitHostState(socket, room);
    });

    socket.on('snowball:setPace', ({ pace } = {}) => {
      const room = rooms[socket.data.snowballCode];
      if (socket.data.snowballRole !== 'host' || !room) return;
      if (room.phase === 'playing' || room.phase === 'countdown') return;
      room.pace = normalizePace(pace);
    });

    socket.on('snowball:startGame', ({ pace } = {}) => {
      const room = rooms[socket.data.snowballCode];
      if (socket.data.snowballRole !== 'host' || !room) return;
      if (room.phase === 'countdown' || room.phase === 'playing') return;
      if (pace) room.pace = normalizePace(pace);
      startCountdown(room);
    });

    socket.on('snowball:rematch', () => {
      const room = rooms[socket.data.snowballCode];
      if (socket.data.snowballRole !== 'host' || !room) return;
      if (room.phase === 'countdown' || room.phase === 'playing') return;
      startCountdown(room);
    });

    socket.on('snowball:backToLobby', () => {
      const room = rooms[socket.data.snowballCode];
      if (socket.data.snowballRole !== 'host' || !room) return;
      clearTimers(room);
      room.phase = 'lobby';
      resetBattleStats(room);
      const { santaCount, queenCount } = getCounts(room);
      io.to(room.code).emit('snowball:backLobby', {
        phase: 'lobby',
        santaHp: MAX_HP,
        queenHp: MAX_HP,
        santaCount,
        queenCount
      });
    });

    socket.on('snowball:resetRoom', () => {
      const room = rooms[socket.data.snowballCode];
      if (socket.data.snowballRole !== 'host' || !room) return;
      clearTimers(room);
      room.phase = 'lobby';
      room.players.clear();
      resetBattleStats(room);

      // Повертаємо всіх гравців до вибору команди, а ведучому повністю скидаємо арену
      io.to(room.code).emit('snowball:reset', {
        message: 'Команди очищено — обери сторону знову!',
        santaHp: MAX_HP,
        queenHp: MAX_HP,
        santaCount: 0,
        queenCount: 0
      });
      if (room.hostId) {
        io.to(room.hostId).emit('snowball:backLobby', {
          phase: 'lobby',
          reset: true,
          santaHp: MAX_HP,
          queenHp: MAX_HP,
          santaCount: 0,
          queenCount: 0
        });
      }
      io.to(room.code).emit('snowball:counts', { santaCount: 0, queenCount: 0 });
    });

    socket.on('snowball:join', ({ code, team, playerToken } = {}) => {
      const roomCode = String(code || '').trim();
      const room = rooms[roomCode];
      if (!room) {
        return socket.emit('snowball:error', {
          message: 'Кімнату не знайдено. Перевір код або відскануй QR заново.'
        });
      }

      const token = String(playerToken || '').trim().slice(0, 80) || genToken();
      let player = room.players.get(token);

      if (player) {
        player.socketId = socket.id;
        player.connected = true;
        if ((room.phase === 'lobby' || room.phase === 'finished') && (team === 'santa' || team === 'queen')) {
          player.team = team;
        }
      } else {
        player = {
          token,
          socketId: socket.id,
          team: normalizeTeam(team),
          connected: true,
          throws: 0,
          windowStart: 0,
          windowCount: 0
        };
        room.players.set(token, player);
      }

      socket.join(roomCode);
      socket.data.snowballRole = 'player';
      socket.data.snowballCode = roomCode;
      socket.data.snowballToken = token;

      const { santaCount, queenCount } = getCounts(room);
      socket.emit('snowball:joined', {
        code: room.code,
        playerToken: token,
        team: player.team,
        phase: room.phase,
        santaHp: Math.max(0, room.santaHp),
        queenHp: Math.max(0, room.queenHp),
        santaCount,
        queenCount,
        myThrows: player.throws,
        winner: room.winner
      });

      scheduleCounts(room);
    });

    socket.on('snowball:switchTeam', ({ team } = {}) => {
      const room = rooms[socket.data.snowballCode];
      const token = socket.data.snowballToken;
      if (!room || !token) return;
      if (room.phase !== 'lobby' && room.phase !== 'finished') {
        return socket.emit('snowball:error', {
          message: 'Змінити команду можна до старту або після завершення бою.'
        });
      }
      const player = room.players.get(token);
      if (!player) return;
      player.team = team === 'queen' || team === 'santa'
        ? team
        : (player.team === 'santa' ? 'queen' : 'santa');

      const counts = getCounts(room);
      socket.emit('snowball:teamSwitched', {
        team: player.team,
        santaCount: counts.santaCount,
        queenCount: counts.queenCount
      });
      scheduleCounts(room);
    });

    socket.on('snowball:throwBatch', ({ count } = {}) => {
      const room = rooms[socket.data.snowballCode];
      const token = socket.data.snowballToken;
      if (!room || !token || room.phase !== 'playing') return;

      const player = room.players.get(token);
      if (!player) return;
      player.connected = true;

      const rawCount = Math.min(12, Math.max(0, Math.floor(Number(count) || 0)));
      if (!rawCount) return;

      const now = Date.now();
      if (!player.windowStart || now - player.windowStart >= 1000) {
        player.windowStart = now;
        player.windowCount = 0;
      }

      const allowance = Math.max(0, MAX_TAPS_PER_SEC - player.windowCount);
      const accepted = Math.min(rawCount, allowance);
      if (!accepted) return;

      player.windowCount += accepted;
      player.throws += accepted;

      const { santaCount, queenCount } = getCounts(room);
      const targetPerPlayer = PACE_TAPS_PER_PLAYER[room.pace] || PACE_TAPS_PER_PLAYER.normal;

      if (player.team === 'santa') {
        const dmg = (accepted * MAX_HP) / (targetPerPlayer * Math.max(1, santaCount));
        room.queenHp -= dmg;
        room.santaThrows += accepted;
        room.santaDelta += accepted;
      } else {
        const dmg = (accepted * MAX_HP) / (targetPerPlayer * Math.max(1, queenCount));
        room.santaHp -= dmg;
        room.queenThrows += accepted;
        room.queenDelta += accepted;
      }
    });

    socket.on('disconnect', () => {
      const code = socket.data.snowballCode;
      if (!code) return;
      const room = rooms[code];
      if (!room) return;

      if (socket.data.snowballRole === 'host' && room.hostId === socket.id) {
        room.hostId = null;
        room.cleanupTimer = setTimeout(() => cleanupRoom(room.code), HOST_GRACE_MS);
      } else if (socket.data.snowballRole === 'player' && socket.data.snowballToken) {
        const player = room.players.get(socket.data.snowballToken);
        if (player && player.socketId === socket.id) {
          player.connected = false;
          scheduleCounts(room);
        }
      }
    });
  });
};