const express = require('express');
const http = require('http');
const fs = require('fs');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const HOST_PASSWORD = process.env.HOST_PASSWORD || 'Nakonechnyi2026!';
const DATA_DIR = path.join(__dirname, 'data');
const SONGS_DIR = path.join(__dirname, 'public', 'songs');
const SONGS_FILE = path.join(DATA_DIR, 'songs.json');

// Автоматично створюємо папки, якщо їх ще немає
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(SONGS_DIR)) fs.mkdirSync(SONGS_DIR, { recursive: true });

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({ limit: '25mb' }));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'host.html'));
});

function readSongs() {
  if (!fs.existsSync(SONGS_FILE)) return [];
  const raw = fs.readFileSync(SONGS_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function writeSongs(songs) {
  fs.writeFileSync(SONGS_FILE, JSON.stringify(songs, null, 2), 'utf8');
}

function parseLrcText(lrcText, fallbackDuration = 60) {
  if (!lrcText || !String(lrcText).trim()) return [];
  const lines = String(lrcText).split(/\r?\n/);
  const timed = [];
  const plain = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\]/g;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const matches = [...trimmed.matchAll(timeRegex)];
    if (matches.length > 0) {
      const text = trimmed.replace(timeRegex, '').trim();
      if (!text) continue;
      for (const m of matches) {
        const min = Number(m[1]);
        const sec = Number(m[2]);
        const fracRaw = m[3] || '0';
        const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
        timed.push({ time: +(min * 60 + sec + frac).toFixed(2), text });
      }
    } else {
      plain.push(trimmed);
    }
  }

  if (timed.length > 0) {
    return timed.sort((a, b) => a.time - b.time);
  }

  // Якщо вставили звичайний текст без таймкодів — розбиваємо рівномірно
  if (plain.length > 0) {
    const step = Math.max(2, Number(fallbackDuration || 60) / plain.length);
    return plain.map((text, idx) => ({
      time: +(idx * step).toFixed(2),
      text
    }));
  }

  return [];
}

// API: отримати каталог пісень
app.get('/api/songs', (req, res) => {
  try {
    return res.json(readSongs());
  } catch (err) {
    console.error('Помилка читання songs.json:', err.message);
    return res.status(500).json({ error: 'Не вдалося прочитати каталог пісень.' });
  }
});

// API: додати нову пісню (з MP3/WAV/OGG або без нього + LRC-текст)
app.post('/api/songs', (req, res) => {
  try {
    const {
      title,
      artist,
      speed = 220,
      duration = 60,
      lrcText = '',
      audioBase64 = '',
      audioFilename = ''
    } = req.body || {};

    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) {
      return res.status(400).json({ error: 'Вкажи назву пісні!' });
    }

    const cleanArtist = String(artist || '').trim() || 'Невідомий виконавець';
    const safeId = `song-${Date.now()}`;
    let audioUrl = '';

    if (audioBase64 && String(audioBase64).includes(',')) {
      const base64Data = String(audioBase64).split(',')[1];
      const extMatch = String(audioFilename || '').toLowerCase().match(/\.(mp3|wav|ogg|m4a)$/);
      const ext = extMatch ? extMatch[1] : 'mp3';
      const fileName = `${safeId}.${ext}`;
      const filePath = path.join(SONGS_DIR, fileName);
      fs.writeFileSync(filePath, Buffer.from(base64Data, 'base64'));
      audioUrl = `/songs/${fileName}`;
    }

    const cleanDuration = Math.max(10, Number(duration) || 60);
    const newSong = {
      id: safeId,
      title: cleanTitle,
      artist: cleanArtist,
      audioUrl,
      duration: cleanDuration,
      speed: Math.max(140, Math.min(360, Number(speed) || 220)),
      lyrics: parseLrcText(lrcText, cleanDuration)
    };

    const songs = readSongs();
    songs.push(newSong);
    writeSongs(songs);

    console.log(`[songs] + "${cleanTitle}" — ${cleanArtist}${audioUrl ? ` (${audioUrl})` : ''}`);
    return res.status(201).json({ song: newSong });
  } catch (err) {
    console.error('Помилка збереження пісні:', err.message);
    return res.status(500).json({ error: 'Не вдалося зберегти пісню на сервері.' });
  }
});

const rooms = {};
const ICONS = ['🚀', '🏎️', '⚡', '🔥', '🛸', '🐺', '🦁', '🐉', '🦈', '🦄'];
const TEAM_ICONS = ['🔥', '⚡', '🚀', '💎', '👑', '🐉', '🦁', '🛸'];
const NEON_COLORS = ['#00f3ff', '#ff007f', '#39ff14', '#ffe600', '#bf00ff', '#ff6600', '#00ffcc', '#ff3366'];
const shakeRooms = {};

function generateShakeRoomCode() {
  let code;
  do {
    code = Math.floor(1000 + Math.random() * 9000).toString();
  } while (shakeRooms[code]);
  return code;
}

function clearShakeIntervals(room) {
  if (room.timerInterval) clearInterval(room.timerInterval);
  if (room.tickInterval) clearInterval(room.tickInterval);
  room.timerInterval = null;
  room.tickInterval = null;
}

function finishShakeRoom(code) {
  const room = shakeRooms[code];
  if (!room || room.state === 'finished') return;
  room.state = 'finished';
  clearShakeIntervals(room);
  const totalPoints = Object.values(room.players).reduce((sum, player) => sum + (Number(player.energy) || 0), 0);
  const amount = Math.round(totalPoints * 100);
  const leaderboard = Object.values(room.players)
    .map(player => ({
      id: player.id,
      name: player.name,
      points: Number(player.energy) || 0,
      amount: Math.round((Number(player.energy) || 0) * 100)
    }))
    .sort((a, b) => b.points - a.points);
  io.to(code).emit('shake:finished', {
    totalPoints,
    amount,
    fullCapacity: 70000,
    leaderboard
  });
}

const SPEED_MULTIPLIER = 0.003;
const TEAM_SPEED_MULTIPLIER = 0.032; // Для інтервалу 150ms (середня гучність команди)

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

function getSortedTeams(room) {
  return Object.values(room.activeTeams).sort((a, b) => {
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

function getTeamMvps(room) {
  const teams = getSortedTeams(room);
  return teams.map(team => {
    const members = Object.values(room.allPlayers).filter(p => p.teamId === team.id);
    const totalTeamVol = members.reduce((sum, p) => sum + (p.roundVolume || 0), 0);
    const sortedMembers = [...members].sort((a, b) => (b.roundVolume || 0) - (a.roundVolume || 0));
    const mvp = sortedMembers[0] || null;
    const contributionPct = mvp && totalTeamVol > 0
      ? Math.round((mvp.roundVolume / totalTeamVol) * 100)
      : 0;

    return {
      teamId: team.id,
      teamName: team.name,
      teamIcon: team.icon,
      teamColor: team.color,
      memberCount: members.length,
      mvpName: mvp ? mvp.name : '—',
      mvpIcon: mvp ? mvp.icon : '',
      contributionPct
    };
  });
}

function clearRoomIntervals(room) {
  if (room.timerInterval) {
    clearInterval(room.timerInterval);
    room.timerInterval = null;
  }
  if (room.teamTickInterval) {
    clearInterval(room.teamTickInterval);
    room.teamTickInterval = null;
  }
}

function finishRace(roomCode) {
  const room = rooms[roomCode];
  if (!room || room.state === 'finished') return;

  room.state = 'finished';
  clearRoomIntervals(room);

  if (room.mode === 'team') {
    const ranking = getSortedTeams(room);
    const teamMvps = getTeamMvps(room);
    io.to(roomCode).emit('race:finished', {
      mode: 'team',
      ranking,
      teamMvps,
      round: room.round
    });
    console.log(`[${roomCode}] Командний раунд ${room.round} завершено! Лідер: ${ranking[0]?.name || '—'}`);
  } else {
    const ranking = getSortedPlayers(room);
    io.to(roomCode).emit('race:finished', {
      mode: 'solo',
      ranking,
      round: room.round
    });
    console.log(`[${roomCode}] Раунд ${room.round} завершено! Переможець: ${ranking[0]?.name || '—'}`);
  }
}

function launchCountdown(roomCode, duration) {
  const room = rooms[roomCode];
  if (!room) return;

  clearRoomIntervals(room);

  room.timeLeft = Number(duration) || 60;
  room.state = 'countdown';

  Object.values(room.players).forEach(p => {
    p.progress = 0;
    p.finishTime = null;
    p.roundVolume = 0;
    p.currentVolume = 0;
  });

  if (room.mode === 'team') {
    Object.values(room.activeTeams).forEach(t => {
      t.progress = 0;
      t.finishTime = null;
      t.currentVolume = 0;
    });
  }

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
        mode: room.mode,
        duration: room.timeLeft,
        round: room.round,
        players: Object.values(room.players),
        teams: room.mode === 'team' ? Object.values(room.activeTeams) : []
      });

      if (room.mode === 'team') {
        room.teamTickInterval = setInterval(() => {
          if (!rooms[roomCode] || room.state !== 'racing') return;

          let someoneFinished = false;
          const teamsArr = Object.values(room.activeTeams);

          teamsArr.forEach(team => {
            const members = Object.values(room.players).filter(p => p.teamId === team.id);
            const avgVol = members.length > 0
              ? members.reduce((sum, p) => sum + (p.currentVolume || 0), 0) / members.length
              : 0;

            team.currentVolume = Math.round(avgVol);
            if (team.progress < 100 && avgVol > 0) {
              team.progress = Math.min(100, +(team.progress + avgVol * TEAM_SPEED_MULTIPLIER).toFixed(2));
              if (team.progress >= 100 && !team.finishTime) {
                team.finishTime = Date.now() - room.startTime;
                someoneFinished = true;
              }
            }
          });

          const ranking = getSortedTeams(room);
          io.to(room.hostId).emit('host:teamRaceUpdate', { ranking });

          Object.values(room.players).forEach(p => {
            const teamPlace = ranking.findIndex(t => t.id === p.teamId) + 1;
            const team = room.activeTeams[p.teamId];
            if (teamPlace > 0 && team) {
              const members = Object.values(room.players).filter(m => m.teamId === p.teamId);
              const totalVol = members.reduce((s, m) => s + (m.roundVolume || 0), 0);
              const contribution = totalVol > 0 ? Math.round(((p.roundVolume || 0) / totalVol) * 100) : 0;
              io.to(p.id).emit('player:teamStats', {
                progress: Math.round(team.progress),
                place: teamPlace,
                teamName: team.name,
                contribution
              });
            }
          });

          if (someoneFinished) finishRace(roomCode);
        }, 150);
      }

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

  socket.on('host:createRoom', ({ mode = 'solo', teamNames = [] } = {}) => {
    if (!socket.data.authenticated) {
      return socket.emit('host:authError', { message: 'Спочатку введи пароль!' });
    }

    const code = generateRoomCode();
    const isTeam = mode === 'team';
    const teamsMap = {};

    if (isTeam) {
      const names = Array.isArray(teamNames) && teamNames.length >= 2
        ? teamNames.slice(0, 8)
        : ['Команда 1', 'Команда 2'];

      names.forEach((rawName, idx) => {
        const tid = `t${idx + 1}`;
        const cleanName = String(rawName || '').trim().slice(0, 20) || `Команда ${idx + 1}`;
        teamsMap[tid] = {
          id: tid,
          name: cleanName,
          icon: TEAM_ICONS[idx % TEAM_ICONS.length],
          color: NEON_COLORS[idx % NEON_COLORS.length],
          progress: 0,
          currentVolume: 0,
          finishTime: null
        };
      });
    }

    rooms[code] = {
      hostId: socket.id,
      mode: isTeam ? 'team' : 'solo',
      teams: teamsMap,
      activeTeams: { ...teamsMap },
      state: 'lobby',
      players: {},
      allPlayers: {},
      baseDuration: 60,
      timeLeft: 60,
      round: 1,
      startTime: null,
      timerInterval: null,
      teamTickInterval: null
    };

    socket.join(code);
    socket.data.role = 'host';
    socket.data.roomCode = code;

    socket.emit('host:roomCreated', {
      roomCode: code,
      mode: rooms[code].mode,
      teams: Object.values(teamsMap)
    });
    console.log(`[${code}] Створено кімнату (${rooms[code].mode})`);
  });

  socket.on('player:joinRoom', ({ roomCode, name, teamId }) => {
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

    if (room.mode === 'team' && !existing && (!teamId || !room.teams[teamId])) {
      return socket.emit('player:selectTeam', {
        roomCode: code,
        name: playerName,
        teams: Object.values(room.teams)
      });
    }

    if (existing) {
      delete room.players[existing.id];
      delete room.allPlayers[existing.id];
      existing.id = socket.id;
      room.allPlayers[socket.id] = existing;
      if (room.state === 'lobby') {
        room.players[socket.id] = existing;
      } else if (room.mode === 'team' && room.activeTeams[existing.teamId]) {
        room.players[socket.id] = existing;
      }
    } else {
      const assignedTeam = room.mode === 'team' ? room.teams[teamId] : null;
      const playerObj = {
        id: socket.id,
        name: playerName,
        icon: assignedTeam ? assignedTeam.icon : ICONS[Math.floor(Math.random() * ICONS.length)],
        color: assignedTeam ? assignedTeam.color : NEON_COLORS[Math.floor(Math.random() * NEON_COLORS.length)],
        teamId: assignedTeam ? assignedTeam.id : null,
        teamName: assignedTeam ? assignedTeam.name : null,
        progress: 0,
        currentVolume: 0,
        roundVolume: 0,
        finishTime: null
      };
      room.players[socket.id] = playerObj;
      room.allPlayers[socket.id] = playerObj;
      console.log(`[${code}] + ${playerName}${assignedTeam ? ` (${assignedTeam.name})` : ''}`);
    }

    socket.join(code);
    socket.data.role = 'player';
    socket.data.roomCode = code;

    socket.emit('player:joined', {
      roomCode: code,
      mode: room.mode,
      player: room.allPlayers[socket.id],
      state: room.state
    });

    io.to(room.hostId).emit('host:playersUpdated', Object.values(room.players));
  });

  socket.on('host:startRace', ({ duration = 60 } = {}) => {
    const { role, roomCode } = socket.data || {};
    if (role !== 'host' || !rooms[roomCode]) return;
    const room = rooms[roomCode];
    if (Object.keys(room.players).length === 0) return;

    room.baseDuration = Number(duration) || 60;
    room.round = 1;
    room.players = { ...room.allPlayers };
    if (room.mode === 'team') {
      room.activeTeams = { ...room.teams };
    }
    const dur = getRoundDuration(room.baseDuration, 1);
    launchCountdown(roomCode, dur);
  });

  socket.on('host:nextRound', () => {
    const { role, roomCode } = socket.data || {};
    if (role !== 'host' || !rooms[roomCode]) return;
    const room = rooms[roomCode];

    if (room.mode === 'team') {
      const ranking = getSortedTeams(room);
      if (room.round === 1) {
        const keepCount = Math.min(ranking.length, 4);
        const topTeams = ranking.slice(0, keepCount);
        const topTeamIds = new Set(topTeams.map(t => t.id));
        Object.values(room.players).forEach(p => {
          if (!topTeamIds.has(p.teamId)) io.to(p.id).emit('player:eliminated');
        });
        room.activeTeams = {};
        topTeams.forEach(t => { room.activeTeams[t.id] = t; });
        room.players = {};
        Object.values(room.allPlayers).forEach(p => {
          if (topTeamIds.has(p.teamId)) room.players[p.id] = p;
        });
        room.round = 2;
      } else if (room.round === 2) {
        const keepCount = Math.min(ranking.length, 3);
        const topTeams = ranking.slice(0, keepCount);
        const topTeamIds = new Set(topTeams.map(t => t.id));
        Object.values(room.players).forEach(p => {
          if (!topTeamIds.has(p.teamId)) io.to(p.id).emit('player:eliminated');
        });
        room.activeTeams = {};
        topTeams.forEach(t => { room.activeTeams[t.id] = t; });
        room.players = {};
        Object.values(room.allPlayers).forEach(p => {
          if (topTeamIds.has(p.teamId)) room.players[p.id] = p;
        });
        room.round = 3;
      } else {
        return;
      }
    } else {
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
    }

    const dur = getRoundDuration(room.baseDuration, room.round);
    launchCountdown(roomCode, dur);
  });

  socket.on('host:backToLobby', () => {
    const { role, roomCode } = socket.data || {};
    if (role !== 'host' || !rooms[roomCode]) return;
    const room = rooms[roomCode];

    clearRoomIntervals(room);

    room.players = { ...room.allPlayers };
    Object.values(room.players).forEach(p => {
      p.progress = 0;
      p.currentVolume = 0;
      p.roundVolume = 0;
      p.finishTime = null;
    });
    if (room.mode === 'team') {
      room.activeTeams = { ...room.teams };
      Object.values(room.teams).forEach(t => {
        t.progress = 0;
        t.currentVolume = 0;
        t.finishTime = null;
      });
    }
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

    if (room.state === 'racing') {
      player.roundVolume = (player.roundVolume || 0) + safeVol;

      if (room.mode === 'solo' && player.progress < 100) {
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
      }
    } else if (room.state === 'lobby') {
      io.to(room.hostId).emit('host:playerVolume', { id: socket.id, volume: safeVol });
    }
  });

  socket.on('shake:createRoom', ({ duration = 30 } = {}) => {
    if (!socket.data.authenticated) {
      return socket.emit('shake:error', { message: 'Потрібна авторизація ведучого.' });
    }
    const code = generateShakeRoomCode();
    const safeDuration = [30, 45, 60].includes(Number(duration)) ? Number(duration) : 30;
    shakeRooms[code] = {
      hostId: socket.id,
      state: 'lobby',
      duration: safeDuration,
      timeLeft: safeDuration,
      players: {},
      timerInterval: null,
      tickInterval: null
    };
    socket.join(code);
    socket.data.shakeRole = 'host';
    socket.data.shakeRoomCode = code;
    socket.emit('shake:roomCreated', { code, duration: safeDuration });
  });

  socket.on('shake:join', ({ code, name }) => {
    const roomCode = String(code || '').trim();
    const room = shakeRooms[roomCode];
    const playerName = String(name || '').trim().slice(0, 16);
    if (!room) return socket.emit('shake:error', { message: 'Кімнату не знайдено.' });
    if (!playerName) return socket.emit('shake:error', { message: 'Введи ім’я.' });
    if (room.state !== 'lobby') return socket.emit('shake:error', { message: 'Раунд уже триває.' });

    room.players[socket.id] = {
      id: socket.id,
      name: playerName,
      energy: 0,
      joinedAt: Date.now()
    };
    socket.join(roomCode);
    socket.data.shakeRole = 'player';
    socket.data.shakeRoomCode = roomCode;
    socket.emit('shake:joined', { code: roomCode, name: playerName });
    io.to(room.hostId).emit('shake:playersUpdated', Object.values(room.players));
  });

  socket.on('shake:start', () => {
    if (socket.data.shakeRole !== 'host') return;
    const code = socket.data.shakeRoomCode;
    const room = shakeRooms[code];
    if (!room || room.state !== 'lobby' || Object.keys(room.players).length === 0) return;
    Object.values(room.players).forEach(p => { p.energy = 0; });
    room.timeLeft = room.duration;
    room.state = 'countdown';
    io.to(code).emit('shake:countdown', { count: 3 });

    let count = 3;
    room.timerInterval = setInterval(() => {
      count -= 1;
      if (count > 0) {
        io.to(code).emit('shake:countdown', { count });
        return;
      }
      clearInterval(room.timerInterval);
      room.timerInterval = null;
      if (!shakeRooms[code]) return;
      room.state = 'playing';
      io.to(code).emit('shake:started', { duration: room.duration });
      room.timerInterval = setInterval(() => {
        room.timeLeft -= 1;
        io.to(code).emit('shake:timer', { timeLeft: Math.max(0, room.timeLeft) });
        if (room.timeLeft <= 0) finishShakeRoom(code);
      }, 1000);
    }, 1000);
  });

  socket.on('shake:energy', (energy) => {
    if (socket.data.shakeRole !== 'player') return;
    const code = socket.data.shakeRoomCode;
    const room = shakeRooms[code];
    const player = room && room.players[socket.id];
    if (!room || !player || room.state !== 'playing') return;
    const pulse = Math.max(0, Math.min(50, Number(energy) || 0));
    if (!pulse) return;
    player.energy = (Number(player.energy) || 0) + pulse;
    const totalPoints = Object.values(room.players).reduce((sum, p) => sum + (Number(p.energy) || 0), 0);
    io.to(room.hostId).emit('shake:aggregateUpdate', {
      totalPoints,
      amount: Math.round(totalPoints * 100),
      fullCapacity: 70000
    });
  });

  socket.on('shake:reset', () => {
    if (socket.data.shakeRole !== 'host') return;
    const code = socket.data.shakeRoomCode;
    const room = shakeRooms[code];
    if (!room) return;
    clearShakeIntervals(room);
    room.state = 'lobby';
    room.timeLeft = room.duration;
    Object.values(room.players).forEach(p => { p.energy = 0; });
    io.to(code).emit('shake:reset');
    io.to(room.hostId).emit('shake:playersUpdated', Object.values(room.players));
  });

  socket.on('disconnect', () => {
    const shakeCode = socket.data.shakeRoomCode;
    const shakeRoom = shakeCode ? shakeRooms[shakeCode] : null;
    if (shakeRoom) {
      if (socket.data.shakeRole === 'host') {
        clearShakeIntervals(shakeRoom);
        io.to(shakeCode).emit('shake:error', { message: 'Ведучий завершив кімнату.' });
        delete shakeRooms[shakeCode];
      } else if (shakeRoom.players[socket.id]) {
        delete shakeRoom.players[socket.id];
        io.to(shakeRoom.hostId).emit('shake:playersUpdated', Object.values(shakeRoom.players));
      }
    }
    const { role, roomCode } = socket.data || {};
    if (!roomCode || !rooms[roomCode]) return;
    const room = rooms[roomCode];

    if (role === 'host') {
      clearRoomIntervals(room);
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