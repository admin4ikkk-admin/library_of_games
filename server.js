const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const HOST_PASSWORD = process.env.HOST_PASSWORD || 'Nakonechnyi2026!';

app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'host.html'));
});

const rooms = {};
const ICONS = ['🚀', '🏎️', '⚡', '🔥', '🛸', '🐺', '🦁', '🐉', '🦈', '🦄'];
const NEON_COLORS = ['#00f3ff', '#ff007f', '#39ff14', '#ffe600', '#bf00ff', '#ff6600', '#00ffcc'];
const SPEED_MULTIPLIER = 0.001;

function generateRoomCode() {
  let code;
  do {
    code = Math.floor(1000 + Math.random() * 9000).toString();
  } while (rooms[code]);
  return code;
}

function getSortedPlayers(room) {
  return Object.values(room.players).sort((a, b) => {
    if (b.progress !== a.progress) return b.progress - a.progress;
    return (a.finishTime || Infinity) - (b.finishTime || Infinity);
  });
}

function getRoundDuration(baseDuration, round) {
  if (baseDuration === 60) return 60;
  if (baseDuration === 90) return round === 3 ? 60 : 90;
  if (baseDuration === 120) {
    if (round === 1) return 120;
    if (round === 2) return 90;
    return 60;
  }
  return baseDuration;
}

function finishRace(roomCode) {
  const room = rooms[roomCode];
  if (!room || room.state === 'finished') return;

  room.state = 'finished';
  if (room.timerInterval) {
    clearInterval(room.timerInterval);
    room.timerInterval = null;
  }

  const ranking = getSortedPlayers(room);
  io.to(roomCode).emit('race:finished', {
    ranking,
    round: room.round
  });
  console.log(`[${roomCode}] Раунд ${room.round} завершено! Переможець: ${ranking[0]?.name || '—'}`);
}

function launchCountdown(roomCode, duration) {
  const room = rooms[roomCode];
  if (!room) return;

  if (room.timerInterval) {
    clearInterval(room.timerInterval);
    room.timerInterval = null;
  }

  room.timeLeft = Number(duration) || 60;
  room.state = 'countdown';

  Object.values(room.players).forEach(p => {
    p.progress = 0;
    p.finishTime = null;
  });

  io.to(room.hostId).emit('host:playersUpdated', Object.values(room.players));

  let count = 3;
  io.to(roomCode).emit('race:countdown', { count });

  const cdInterval = setInterval(() => {
    count -= 1;
    if (count > 0) {
      io.to(roomCode).emit('race:countdown', { count });
    } else {
      clearInterval(cdInterval);
      if (!rooms[roomCode]) return;

      room.state = 'racing';
      room.startTime = Date.now();
      io.to(roomCode).emit('race:started', {
        duration: room.timeLeft,
        round: room.round,
        players: Object.values(room.players)
      });

      room.timerInterval = setInterval(() => {
        room.timeLeft -= 1;
        io.to(roomCode).emit('race:timer', { timeLeft: Math.max(0, room.timeLeft) });
        if (room.timeLeft <= 0) finishRace(roomCode);
      }, 1000);
    }
  }, 1000);
}

io.on('connection', (socket) => {
  socket.on('host:auth', (password) => {
    if (password === HOST_PASSWORD) {
      socket.data.authenticated = true;
      socket.emit('host:authSuccess');
    } else {
      socket.emit('host:authError', { message: 'Невірний пароль доступу!' });
    }
  });

  socket.on('host:createRoom', () => {
    if (!socket.data.authenticated) {
      return socket.emit('host:authError', { message: 'Спочатку введи пароль!' });
    }

    const code = generateRoomCode();
    rooms[code] = {
      hostId: socket.id,
      state: 'lobby',
      players: {},
      allPlayers: {},
      baseDuration: 60,
      timeLeft: 60,
      round: 1, // 1: усі, 2: ТОП-20, 3: ТОП-5 (фінал)
      startTime: null,
      timerInterval: null
    };

    socket.join(code);
    socket.data.role = 'host';
    socket.data.roomCode = code;

    socket.emit('host:roomCreated', { roomCode: code });
    console.log(`[${code}] Створено кімнату`);
  });

  socket.on('player:joinRoom', ({ roomCode, name }) => {
    const code = (roomCode || '').trim();
    const playerName = (name || '').trim().slice(0, 16);

    if (!rooms[code]) {
      return socket.emit('player:error', { message: 'Кімнату з таким кодом не знайдено!' });
    }
    if (!playerName) {
      return socket.emit('player:error', { message: 'Введи свій нік!' });
    }

    const room = rooms[code];
    const existing = Object.values(room.allPlayers).find(
      p => p.name.toLowerCase() === playerName.toLowerCase()
    );

    if (room.state !== 'lobby' && !existing) {
      return socket.emit('player:error', { message: 'Гонка вже почалася! Зачекай наступний турнір.' });
    }

    if (existing) {
      delete room.players[existing.id];
      delete room.allPlayers[existing.id];
      existing.id = socket.id;
      room.allPlayers[socket.id] = existing;
      if (room.state === 'lobby') {
        room.players[socket.id] = existing;
      }
    } else {
      const playerObj = {
        id: socket.id,
        name: playerName,
        icon: ICONS[Math.floor(Math.random() * ICONS.length)],
        color: NEON_COLORS[Math.floor(Math.random() * NEON_COLORS.length)],
        progress: 0,
        currentVolume: 0,
        finishTime: null
      };
      room.players[socket.id] = playerObj;
      room.allPlayers[socket.id] = playerObj;
      console.log(`[${code}] + ${playerName}`);
    }

    socket.join(code);
    socket.data.role = 'player';
    socket.data.roomCode = code;

    socket.emit('player:joined', {
      roomCode: code,
      player: room.allPlayers[socket.id],
      state: room.state
    });

    io.to(room.hostId).emit('host:playersUpdated', Object.values(room.players));
  });

  // 1-й заїзд турніру (усі гравці)
  socket.on('host:startRace', ({ duration = 60 } = {}) => {
    const { role, roomCode } = socket.data || {};
    if (role !== 'host' || !rooms[roomCode]) return;
    const room = rooms[roomCode];
    if (Object.keys(room.players).length === 0) return;

    room.baseDuration = Number(duration) || 60;
    room.round = 1;
    room.players = { ...room.allPlayers };
    const dur = getRoundDuration(room.baseDuration, 1);
    launchCountdown(roomCode, dur);
  });

  // Наступний раунд турніру (Раунд 2: ТОП-20, Раунд 3: ТОП-5)
  socket.on('host:nextRound', () => {
    const { role, roomCode } = socket.data || {};
    if (role !== 'host' || !rooms[roomCode]) return;
    const room = rooms[roomCode];

    const ranking = getSortedPlayers(room);
    if (room.round === 1) {
      const top20 = ranking.slice(0, 20);
      const topIds = new Set(top20.map(p => p.id));
      Object.keys(room.players).forEach(id => {
        if (!topIds.has(id)) io.to(id).emit('player:eliminated');
      });
      room.players = {};
      top20.forEach(p => { room.players[p.id] = p; });
      room.round = 2;
    } else if (room.round === 2) {
      const top5 = ranking.slice(0, 5);
      const topIds = new Set(top5.map(p => p.id));
      Object.keys(room.players).forEach(id => {
        if (!topIds.has(id)) io.to(id).emit('player:eliminated');
      });
      room.players = {};
      top5.forEach(p => { room.players[p.id] = p; });
      room.round = 3;
    } else {
      return;
    }

    const dur = getRoundDuration(room.baseDuration, room.round);
    launchCountdown(roomCode, dur);
  });

  // Повернення в лобі (усі гравці знову в строю, раунд 1)
  socket.on('host:backToLobby', () => {
    const { role, roomCode } = socket.data || {};
    if (role !== 'host' || !rooms[roomCode]) return;
    const room = rooms[roomCode];

    if (room.timerInterval) {
      clearInterval(room.timerInterval);
      room.timerInterval = null;
    }

    room.players = { ...room.allPlayers };
    Object.values(room.players).forEach(p => {
      p.progress = 0;
      p.currentVolume = 0;
      p.finishTime = null;
    });
    room.state = 'lobby';
    room.round = 1;

    io.to(roomCode).emit('race:resetToLobby');
    io.to(room.hostId).emit('host:playersUpdated', Object.values(room.players));
  });

  socket.on('player:volume', (volume) => {
    const { role, roomCode } = socket.data || {};
    if (role !== 'player' || !roomCode || !rooms[roomCode]) return;
    const room = rooms[roomCode];
    const player = room.players[socket.id];
    if (!player) return;

    const safeVol = Math.max(0, Math.min(100, Math.round(Number(volume) || 0)));
    player.currentVolume = safeVol;

    if (room.state === 'racing' && player.progress < 100) {
      player.progress = Math.min(100, +(player.progress + safeVol * SPEED_MULTIPLIER).toFixed(2));
      if (player.progress >= 100 && !player.finishTime) {
        player.finishTime = Date.now() - room.startTime;
      }

      const ranking = getSortedPlayers(room);
      const place = ranking.findIndex(p => p.id === socket.id) + 1;

      io.to(room.hostId).emit('host:raceUpdate', {
        id: socket.id,
        volume: safeVol,
        progress: player.progress,
        ranking
      });

      socket.emit('player:stats', {
        progress: Math.round(player.progress),
        place
      });

      if (player.progress >= 100) finishRace(roomCode);
    } else if (room.state === 'lobby') {
      io.to(room.hostId).emit('host:playerVolume', { id: socket.id, volume: safeVol });
    }
  });

  socket.on('disconnect', () => {
    const { role, roomCode } = socket.data || {};
    if (!roomCode || !rooms[roomCode]) return;
    const room = rooms[roomCode];

    if (role === 'host') {
      if (room.timerInterval) clearInterval(room.timerInterval);
      io.to(roomCode).emit('player:error', { message: 'Ведучий завершив кімнату.' });
      delete rooms[roomCode];
    } else if (role === 'player' && room.state === 'lobby') {
      delete room.players[socket.id];
      delete room.allPlayers[socket.id];
      io.to(room.hostId).emit('host:playersUpdated', Object.values(room.players));
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Сервер запущено на порту ${PORT}`);
});