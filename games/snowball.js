const TICK_MS = 180;
const MAX_BATCH = 18;
const MAX_TAPS_PER_SEC = 28;

module.exports = function registerSnowball(io) {
  const rooms = {};

  function genCode() {
    let code;
    do code = String(1000 + Math.floor(Math.random() * 9000));
    while (rooms[code]);
    return code;
  }

  function clearTimers(room) {
    if (room.timer) { clearInterval(room.timer); room.timer = null; }
    if (room.tick) { clearInterval(room.tick); room.tick = null; }
    if (room.cd) { clearInterval(room.cd); room.cd = null; }
  }

  function recalc(room) {
    const q = room.teams.queen;
    const m = room.teams.mykolai;
    q.playerCount = Object.values(room.players).filter(p => p.teamId === 'queen').length;
    m.playerCount = Object.values(room.players).filter(p => p.teamId === 'mykolai').length;
    if (room.scoringMode === 'balanced' && q.playerCount > 0 && m.playerCount > 0) {
      const minCount = Math.min(q.playerCount, m.playerCount);
      q.score = +(q.rawTaps * (minCount / q.playerCount)).toFixed(2);
      m.score = +(m.rawTaps * (minCount / m.playerCount)).toFixed(2);
    } else {
      q.score = q.rawTaps;
      m.score = m.rawTaps;
    }
  }

  function publicTeams(room) {
    recalc(room);
    return { queen: { ...room.teams.queen }, mykolai: { ...room.teams.mykolai } };
  }

  function finish(code) {
    const room = rooms[code];
    if (!room || room.state === 'finished') return;
    clearTimers(room);
    room.state = 'finished';
    const teams = publicTeams(room);
    const winnerId = teams.queen.score > teams.mykolai.score ? 'queen'
      : teams.mykolai.score > teams.queen.score ? 'mykolai' : 'draw';
    const leaders = Object.values(room.players)
      .sort((a, b) => b.taps - a.taps)
      .slice(0, 5)
      .map(p => ({ name: p.name, teamId: p.teamId, taps: p.taps }));
    io.to(code).emit('snowball:finished', { winnerId, scoringMode: room.scoringMode, teams, leaders });
  }

  io.on('connection', (socket) => {
    socket.on('snowball:createRoom', ({ duration = 45, scoringMode = 'balanced' } = {}) => {
      if (!socket.data.authenticated) {
        return socket.emit('snowball:error', { message: 'Потрібна авторизація ведучого.' });
      }
      const code = genCode();
      const safeDur = [30, 45, 60, 90].includes(Number(duration)) ? Number(duration) : 45;
      const safeMode = scoringMode === 'raw' ? 'raw' : 'balanced';
      rooms[code] = {
        code, hostId: socket.id, state: 'lobby', duration: safeDur, timeLeft: safeDur, scoringMode: safeMode,
        teams: {
          queen: { id: 'queen', name: 'Снігова королева', color: '#38bdf8', rawTaps: 0, score: 0, playerCount: 0 },
          mykolai: { id: 'mykolai', name: 'Миколайчик', color: '#ef4444', rawTaps: 0, score: 0, playerCount: 0 }
        },
        players: {}, pendingThrows: { queen: 0, mykolai: 0 }, timer: null, tick: null, cd: null
      };
      socket.join(code);
      socket.data.sbRole = 'host';
      socket.data.sbCode = code;
      socket.emit('snowball:roomCreated', { code, duration: safeDur, scoringMode: safeMode, teams: publicTeams(rooms[code]) });
    });

    socket.on('snowball:join', ({ code, name, teamId } = {}) => {
      const roomCode = String(code || '').trim();
      const room = rooms[roomCode];
      const cleanName = String(name || '').trim().slice(0, 16);
      if (!room) return socket.emit('snowball:error', { message: 'Кімнату не знайдено.' });
      if (!cleanName) return socket.emit('snowball:error', { message: 'Введи ім’я.' });

      let tid = teamId === 'queen' || teamId === 'mykolai' ? teamId : null;
      if (!tid && teamId === 'auto') {
        const t = publicTeams(room);
        tid = t.queen.playerCount <= t.mykolai.playerCount ? 'queen' : 'mykolai';
      }
      if (!tid) return socket.emit('snowball:pickTeam', { code: roomCode, name: cleanName, teams: publicTeams(room) });

      room.players[socket.id] = { id: socket.id, name: cleanName, teamId: tid, taps: 0 };
      socket.join(roomCode);
      socket.data.sbRole = 'player';
      socket.data.sbCode = roomCode;
      const teams = publicTeams(room);
      socket.emit('snowball:joined', { code: roomCode, player: room.players[socket.id], state: room.state, teams, scoringMode: room.scoringMode, timeLeft: room.timeLeft });
      io.to(room.hostId).emit('snowball:playersUpdated', { teams, players: Object.values(room.players) });
    });

    socket.on('snowball:start', () => {
      const room = rooms[socket.data.sbCode];
      if (socket.data.sbRole !== 'host' || !room || room.state !== 'lobby') return;
      if (Object.keys(room.players).length === 0) return;

      clearTimers(room);
      room.teams.queen.rawTaps = 0; room.teams.mykolai.rawTaps = 0;
      room.pendingThrows = { queen: 0, mykolai: 0 };
      Object.values(room.players).forEach(p => { p.taps = 0; });
      room.timeLeft = room.duration;
      room.state = 'countdown';

      let count = 3;
      io.to(room.code).emit('snowball:countdown', { count });
      room.cd = setInterval(() => {
        count -= 1;
        if (count > 0) {
          io.to(room.code).emit('snowball:countdown', { count });
          return;
        }
        clearInterval(room.cd); room.cd = null;
        if (!rooms[room.code]) return;
        room.state = 'playing';
        io.to(room.code).emit('snowball:started', { duration: room.duration, teams: publicTeams(room) });

        room.timer = setInterval(() => {
          room.timeLeft -= 1;
          io.to(room.code).emit('snowball:timer', { timeLeft: Math.max(0, room.timeLeft) });
          if (room.timeLeft <= 0) finish(room.code);
        }, 1000);

        room.tick = setInterval(() => {
          if (!rooms[room.code] || room.state !== 'playing') return;
          const burst = { ...room.pendingThrows };
          room.pendingThrows.queen = 0;
          room.pendingThrows.mykolai = 0;
          io.to(room.code).emit('snowball:tick', { teams: publicTeams(room), burst });
        }, TICK_MS);
      }, 1000);
    });

    socket.on('snowball:tapBatch', ({ count } = {}) => {
      const room = rooms[socket.data.sbCode];
      const player = room && room.players[socket.id];
      if (!room || !player || room.state !== 'playing') return;
      const now = Date.now();
      if (!socket.data.sbWin || now - socket.data.sbWin.start >= 1000) {
        socket.data.sbWin = { start: now, total: 0 };
      }
      const n = Math.max(1, Math.min(MAX_BATCH, Math.round(Number(count) || 0)));
      const allowed = Math.max(0, MAX_TAPS_PER_SEC - socket.data.sbWin.total);
      const safe = Math.min(n, allowed);
      if (!safe) return;
      socket.data.sbWin.total += safe;
      player.taps += safe;
      room.teams[player.teamId].rawTaps += safe;
      room.pendingThrows[player.teamId] += safe;
    });

    socket.on('snowball:reset', () => {
      const room = rooms[socket.data.sbCode];
      if (socket.data.sbRole !== 'host' || !room) return;
      clearTimers(room);
      room.state = 'lobby';
      room.timeLeft = room.duration;
      room.teams.queen.rawTaps = 0; room.teams.mykolai.rawTaps = 0;
      room.pendingThrows = { queen: 0, mykolai: 0 };
      Object.values(room.players).forEach(p => { p.taps = 0; });
      const teams = publicTeams(room);
      io.to(room.code).emit('snowball:reset', { teams });
      io.to(room.hostId).emit('snowball:playersUpdated', { teams, players: Object.values(room.players) });
    });

    socket.on('disconnect', () => {
      const code = socket.data.sbCode;
      const room = code ? rooms[code] : null;
      if (!room) return;
      if (socket.data.sbRole === 'host') {
        clearTimers(room);
        io.to(code).emit('snowball:error', { message: 'Ведучий завершив кімнату.' });
        delete rooms[code];
      } else if (room.players[socket.id]) {
        delete room.players[socket.id];
        io.to(room.hostId).emit('snowball:playersUpdated', { teams: publicTeams(room), players: Object.values(room.players) });
      }
    });
  });
};