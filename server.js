const express = require('express');
const http = require('http');
const fs = require('fs');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

require('./games/camera')(io);
require('./games/tree')(io);
require('./games/builder')(io);
require('./games/snowball')(io);

const HOST_PASSWORD = process.env.HOST_PASSWORD || 'Nakonechnyi2026!';
const DATA_DIR = path.join(__dirname, 'data');
const SONGS_DIR = path.join(__dirname, 'public', 'songs');
const SONGS_FILE = path.join(DATA_DIR, 'songs.json');

// Автоматично створюємо папки, якщо їх ще немає
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(SONGS_DIR)) fs.mkdirSync(SONGS_DIR, { recursive: true });

app.use(express.json({ limit: '25mb' }));

app.get('/health', (req, res) => res.status(200).json({
  status: 'ok',
  uptime: Math.floor(process.uptime()),
  rooms: Object.keys(rooms || {}).length
}));

function sendLibraryHost(res) {
  const hostFile = path.join(__dirname, 'public', 'host.html');
  let html = fs.readFileSync(hostFile, 'utf8');
  if (!html.includes('/library-games.js')) {
    html = html.replace(/<\/body\s*>/i, '  <script src="/library-games.js"></script>\n</body>');
  }
  res.type('html').send(html);
}

app.get(['/', '/host.html'], (req, res) => sendLibraryHost(res));
app.use(express.static(path.join(__dirname, 'public')));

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
const auctionRooms = {};
const pixelRooms = {};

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

// Соло: залишаємо перевірений коефіцієнт 0.003 (при пакеті раз на 100мс)
const SPEED_MULTIPLIER = 0.003;
// Команди: мінімум 40 сек до 100% при максимальному крику (avgVol = 100%) незалежно від кількості гравців
const TEAM_TARGET_SECONDS = 40;
const RACE_BROADCAST_MS = 150;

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
  if (room.cdInterval) {
    clearInterval(room.cdInterval);
    room.cdInterval = null;
  }
  if (room.timerInterval) {
    clearInterval(room.timerInterval);
    room.timerInterval = null;
  }
  if (room.teamTickInterval) {
    clearInterval(room.teamTickInterval);
    room.teamTickInterval = null;
  }
  if (room.soloTickInterval) {
    clearInterval(room.soloTickInterval);
    room.soloTickInterval = null;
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
    p.lastVolAt = 0;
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

  room.cdInterval = setInterval(() => {
    count -= 1;
    if (count > 0) {
      io.to(roomCode).emit('race:countdown', { count });
    } else {
      clearInterval(room.cdInterval);
      room.cdInterval = null;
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
        room.lastTeamTick = Date.now();
        room.teamTickInterval = setInterval(() => {
          if (!rooms[roomCode] || room.state !== 'racing') return;

          const now = Date.now();
          const dt = Math.min(0.5, Math.max(0.01, (now - (room.lastTeamTick || now)) / 1000));
          room.lastTeamTick = now;

          let someoneFinished = false;
          const playersArr = Object.values(room.players);
          const teamsArr = Object.values(room.activeTeams);
          const teamBuckets = {};

          teamsArr.forEach(t => {
            teamBuckets[t.id] = { count: 0, volSum: 0, totalRoundVol: 0 };
          });

          // Один прохід по гравцях (O(N)) замість вкладених фільтрів
          playersArr.forEach(p => {
            // Плавно зменшуємо гучність лише якщо від телефона не приходив свіжий пакет > 300мс
            if (now - (p.lastVolAt || 0) > 300) {
              p.currentVolume = Math.max(0, (Number(p.currentVolume) || 0) - 10);
            }
            const bucket = teamBuckets[p.teamId];
            if (bucket) {
              bucket.count += 1;
              bucket.volSum += Number(p.currentVolume) || 0;
              bucket.totalRoundVol += Number(p.roundVolume) || 0;
            }
          });

          teamsArr.forEach(team => {
            const bucket = teamBuckets[team.id];
            const avgVol = bucket && bucket.count > 0 ? bucket.volSum / bucket.count : 0;

            team.currentVolume = Math.round(avgVol);
            if (team.progress < 100 && avgVol > 0) {
              // avgVol=100% -> 100 / 40 = 2.5% за секунду -> рівно 40 сек до фінішу
              const delta = (avgVol / TEAM_TARGET_SECONDS) * dt;
              team.progress = Math.min(100, team.progress + delta);
              if (team.progress >= 100 && !team.finishTime) {
                team.finishTime = now - room.startTime;
                someoneFinished = true;
              }
            }
          });

          const ranking = getSortedTeams(room);
          const teamPlaces = {};
          ranking.forEach((t, idx) => { teamPlaces[t.id] = idx + 1; });

          io.to(room.hostId).emit('host:teamRaceUpdate', {
            ranking: ranking.map(t => ({ id: t.id, progress: +t.progress.toFixed(2) }))
          });

          playersArr.forEach(p => {
            const teamPlace = teamPlaces[p.teamId];
            const team = room.activeTeams[p.teamId];
            const bucket = teamBuckets[p.teamId];
            if (teamPlace && team && bucket) {
              const contribution = bucket.totalRoundVol > 0
                ? Math.round(((p.roundVolume || 0) / bucket.totalRoundVol) * 100)
                : 0;
              io.to(p.id).emit('player:teamStats', {
                progress: Math.round(team.progress),
                place: teamPlace,
                teamName: team.name,
                contribution
              });
            }
          });

          if (someoneFinished) finishRace(roomCode);
        }, RACE_BROADCAST_MS);
      } else {
        // Соло: централізоване оновлення раз на 150мс замість розсилки рейтингу на кожен пакет звуку
        room.soloTickInterval = setInterval(() => {
          if (!rooms[roomCode] || room.state !== 'racing') return;

          const ranking = getSortedPlayers(room);
          io.to(room.hostId).emit('host:soloRaceUpdate', {
            ranking: ranking.map(p => ({ id: p.id, progress: +p.progress.toFixed(2) }))
          });

          ranking.forEach((p, idx) => {
            io.to(p.id).emit('player:stats', {
              progress: Math.round(p.progress),
              place: idx + 1
            });
          });
        }, RACE_BROADCAST_MS);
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
  socket.on('host:auth', (password, hostToken) => {
    if (password === HOST_PASSWORD) {
      socket.data.authenticated = true;
      socket.emit('host:authSuccess');
      if (hostToken) {
        const room = Object.values(rooms).find(r => r.hostToken === hostToken && r.hostDisconnectedAt);
        if (room) {
          if (room.hostDisconnectTimer) clearTimeout(room.hostDisconnectTimer);
          room.hostDisconnectTimer = null;
          room.hostDisconnectedAt = null;
          room.hostId = socket.id;
          socket.join(room.code);
          socket.data.role = 'host';
          socket.data.roomCode = room.code;
          socket.emit('host:roomRestored', {
            roomCode: room.code,
            mode: room.mode,
            teams: Object.values(room.teams),
            activeTeams: Object.values(room.activeTeams),
            state: room.state,
            round: room.round,
            timeLeft: room.timeLeft,
            players: Object.values(room.players)
          });
        }
      }
    } else {
      socket.emit('host:authError', { message: 'Невірний пароль доступу!' });
    }
  });

  socket.on('host:createRoom', ({ mode = 'solo', teamNames = [], hostToken } = {}) => {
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
      code,
      hostId: socket.id,
      hostToken: String(hostToken || '').slice(0, 80),
      hostDisconnectedAt: null,
      hostDisconnectTimer: null,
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
      lastTeamTick: null,
      cdInterval: null,
      timerInterval: null,
      teamTickInterval: null,
      soloTickInterval: null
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

  // Легка перевірка режиму кімнати, щоб ховати вибір машинки/кольору в командному режимі
  socket.on('player:checkRoom', ({ roomCode } = {}) => {
    const code = String(roomCode || '').trim();
    const room = /^\d{4}$/.test(code) ? rooms[code] : null;
    if (!room) {
      return socket.emit('player:roomInfo', { roomCode: code, exists: false });
    }
    socket.emit('player:roomInfo', {
      roomCode: code,
      exists: true,
      mode: room.mode,
      state: room.state
    });
  });

  socket.on('player:joinRoom', ({ roomCode, name, teamId, car = '🏎️', flagColor = '#00e5ff', playerToken } = {}) => {
    const code = (roomCode || '').trim();
    const playerName = (name || '').trim().slice(0, 10);
    const allowedCars = ['🏎️', '🚗', '🚙', '🛻', '🏍️', '🚕', '🚓', '🚜', '🚚', '🚌'];
    const allowedColors = ['#00e5ff', '#ff1493', '#39ff14', '#ffd600', '#7c3cff', '#ff5e00', '#245eff', '#ff1744', '#ffffff', '#00a86b', '#f500ff', '#00bfa5'];
    const selectedCar = allowedCars.includes(car) ? car : '🏎️';
    const selectedFlagColor = allowedColors.includes(String(flagColor).toLowerCase()) ? String(flagColor).toLowerCase() : '#00e5ff';
    const token = String(playerToken || '').slice(0, 80);
    if (!token) return socket.emit('player:error', { message: 'Не вдалося визначити сесію гравця. Онови сторінку.' });

    if (!rooms[code]) {
      return socket.emit('player:error', { message: 'Кімнату з таким кодом не знайдено!' });
    }
    const room = rooms[code];
    const existing = Object.values(room.allPlayers).find(p => p.token === token);
    if (!existing && Object.values(room.players).length >= 150) {
      return socket.emit('player:error', { message: 'Кімната досягла максимальної кількості гравців.' });
    }
    if (!playerName) {
      return socket.emit('player:error', { message: 'Введи свій нік!' });
    }

    const nameTaken = Object.values(room.allPlayers).find(p =>
      p.token !== token && p.name.toLowerCase() === playerName.toLowerCase()
    );
    if (nameTaken) {
      return socket.emit('player:error', { message: 'Це ім’я вже зайняте в кімнаті.' });
    }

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
      if (room.mode === 'solo') {
        existing.icon = selectedCar;
        existing.flagColor = selectedFlagColor;
        existing.color = selectedFlagColor;
      }
      existing.token = token;
      room.allPlayers[socket.id] = existing;
      room.players[socket.id] = existing;
    } else {
      const assignedTeam = room.mode === 'team' ? room.teams[teamId] : null;
      const playerObj = {
        id: socket.id,
        name: playerName,
        token,
        icon: selectedCar,
        flagColor: selectedFlagColor,
        color: assignedTeam ? assignedTeam.color : selectedFlagColor,
        teamId: assignedTeam ? assignedTeam.id : null,
        teamName: assignedTeam ? assignedTeam.name : null,
        teamIcon: assignedTeam ? assignedTeam.icon : null,
        progress: 0,
        currentVolume: 0,
        roundVolume: 0,
        lastVolAt: 0,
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
      p.lastVolAt = 0;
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
    const now = Date.now();
    if (!socket.data.volumeWindow || now - socket.data.volumeWindow.start >= 1000) {
      socket.data.volumeWindow = { start: now, count: 0 };
    }
    socket.data.volumeWindow.count += 1;
    if (socket.data.volumeWindow.count > 20) return;
    const room = rooms[roomCode];
    const player = room.players[socket.id];
    if (!player) return;

    const safeVol = Math.max(0, Math.min(100, Math.round(Number(volume) || 0)));
    player.currentVolume = safeVol;
    player.lastVolAt = now;

    if (room.state === 'racing') {
      player.roundVolume = (player.roundVolume || 0) + safeVol;

      if (room.mode === 'solo' && player.progress < 100) {
        player.progress = Math.min(100, player.progress + safeVol * SPEED_MULTIPLIER);
        if (player.progress >= 100 && !player.finishTime) {
          player.finishTime = now - room.startTime;
          finishRace(roomCode);
        }
      }
    } else if (room.state === 'lobby') {
      if (now - (player.lastLobbyEmitAt || 0) >= 120) {
        if (safeVol > 0 || (player.lastEmittedVol || 0) > 0) {
          player.lastLobbyEmitAt = now;
          player.lastEmittedVol = safeVol;
          io.to(room.hostId).emit('host:playerVolume', { id: socket.id, volume: safeVol });
        }
      }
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

  // --- Грошовий аукціон ---
  const auctionDefaultLots = () => [
    { id: 'a1', title: 'Золота картоплина', secret: 'Її знайшли у мішку з звичайною картоплею.', startPrice: 50 },
    { id: 'a2', title: 'Капелюх невидимості', secret: 'Невеликий недолік: він невидимий, а тому й не існує.', startPrice: 50 },
    { id: 'a3', title: 'VIP-квиток на Червону планету', secret: 'Марс може не отримувати сигналів з цієї планети.', startPrice: 100 },
    { id: 'a4', title: 'Одна таємна акція', secret: 'Це акція підтримки місцевого клубу настільних ігор.', startPrice: 50 }
  ];
  function auctionCode() {
    let code;
    do code = String(1000 + Math.floor(Math.random() * 9000)); while (auctionRooms[code]);
    return code;
  }
  function auctionPublic(room) {
    return {
      code: room.code, state: room.state, balance: room.startBalance,
      players: Object.values(room.players).map(p => ({ id: p.id, name: p.name, balance: p.balance, wins: p.wins })),
      lots: room.lots, currentLot: room.currentLot,
      highestBid: room.highestBid, leaderId: room.leaderId, leaderName: room.leaderName,
      timeLeft: room.timeLeft
    };
  }
  function auctionEmit(room) { io.to(room.code).emit('auction:state', auctionPublic(room)); io.to(room.hostId).emit('auction:hostState', auctionPublic(room)); }
  function auctionStop(room) { if (room.timer) clearInterval(room.timer); room.timer = null; }
  function auctionSell(room) {
    if (!room || room.state !== 'bidding') return;
    auctionStop(room);
    const lot = room.currentLot;
    if (lot && room.leaderId && room.highestBid > 0) {
      lot.winnerId = room.leaderId; lot.winnerName = room.leaderName; lot.finalPrice = room.highestBid;
      const player = room.players[room.leaderId];
      if (player) { player.balance -= room.highestBid; player.wins.push({ id: lot.id, title: lot.title, price: room.highestBid }); }
    }
    room.state = 'lot_sold';
    auctionEmit(room);
  }

  socket.on('auction:createRoom', ({ balance = 1000 } = {}) => {
    if (!socket.data.authenticated) return socket.emit('auction:error', { message: 'Потрібна авторизація ведучого.' });
    const code = auctionCode();
    auctionRooms[code] = { code, hostId: socket.id, state: 'lobby', startBalance: [500,1000,2000,5000].includes(Number(balance)) ? Number(balance) : 1000,
      players: {}, lots: auctionDefaultLots().map(l => ({ ...l, winnerId: null, winnerName: null, finalPrice: null })),
      currentLot: null, highestBid: 0, leaderId: null, leaderName: null, history: [], timeLeft: 15, timer: null };
    socket.join(code); socket.data.auctionRole = 'host'; socket.data.auctionCode = code;
    socket.emit('auction:roomCreated', { code });
  });
  socket.on('auction:join', ({ code, name }) => {
    const roomCode = String(code || '').trim(), room = auctionRooms[roomCode], playerName = String(name || '').trim().slice(0,16);
    if (!room) return socket.emit('auction:error', { message: 'Кімнату не знайдено.' });
    if (!playerName) return socket.emit('auction:error', { message: 'Введи ім’я.' });
    room.players[socket.id] = { id: socket.id, name: playerName, balance: room.startBalance, wins: [] };
    socket.join(roomCode); socket.data.auctionRole = 'player'; socket.data.auctionCode = roomCode;
    socket.emit('auction:joined', { code: roomCode, player: room.players[socket.id] });
    auctionEmit(room);
  });
  socket.on('auction:addLot', ({ title, secret, startPrice }) => {
    if (socket.data.auctionRole !== 'host') return;
    const room = auctionRooms[socket.data.auctionCode]; if (!room) return;
    const clean = String(title || '').trim(); if (!clean) return socket.emit('auction:error', { message: 'Введи назву лота.' });
    room.lots.push({ id: `lot-${Date.now()}`, title: clean.slice(0,60), secret: String(secret || '').trim().slice(0,160), startPrice: Math.max(0, Number(startPrice) || 0), winnerId:null, winnerName:null, finalPrice:null });
    auctionEmit(room);
  });
  socket.on('auction:removeLot', ({ id }) => { const room = auctionRooms[socket.data.auctionCode]; if (socket.data.auctionRole === 'host' && room) { room.lots = room.lots.filter(l => l.id !== id); auctionEmit(room); } });
  socket.on('auction:startLot', ({ id }) => {
    const room = auctionRooms[socket.data.auctionCode]; if (socket.data.auctionRole !== 'host' || !room) return;
    const lot = room.lots.find(l => l.id === id); if (!lot) return;
    auctionStop(room); room.state = 'bidding'; room.currentLot = { ...lot }; room.highestBid = Number(lot.startPrice) || 0;
    room.leaderId = null; room.leaderName = null; room.history = []; room.timeLeft = 15;
    auctionEmit(room);
    room.timer = setInterval(() => {
      if (!auctionRooms[room.code] || room.state !== 'bidding') return;
      room.timeLeft -= 1;
      if (room.timeLeft <= 0) { room.timeLeft = 0; auctionSell(room); return; }
      auctionEmit(room);
    }, 1000);
  });
  socket.on('auction:bid', ({ amount }) => {
    const room = auctionRooms[socket.data.auctionCode]; const player = room && room.players[socket.id];
    if (!room || socket.data.auctionRole !== 'player' || !player) return;
    const bid = Number(amount);
    if (room.state !== 'bidding') return socket.emit('auction:error', { message: 'Торги зараз не активні.' });
    if (!Number.isFinite(bid) || bid <= room.highestBid) return socket.emit('auction:error', { message: 'Ставка має перевищувати поточну.' });
    if (bid > player.balance) return socket.emit('auction:error', { message: 'Недостатньо кредитів.' });
    room.history.push({ bid, playerId: socket.id, playerName: player.name, previousBid: room.highestBid, previousLeaderId: room.leaderId, previousLeaderName: room.leaderName });
    room.highestBid = bid; room.leaderId = socket.id; room.leaderName = player.name;
    if (room.timeLeft < 10) room.timeLeft = 10;
    auctionEmit(room);
  });
  socket.on('auction:undoBid', () => {
    const room = auctionRooms[socket.data.auctionCode]; if (socket.data.auctionRole !== 'host' || !room || room.state !== 'bidding') return;
    const last = room.history.pop(); if (!last) return socket.emit('auction:error', { message: 'Немає ставки для скасування.' });
    room.highestBid = last.previousBid; room.leaderId = last.previousLeaderId; room.leaderName = last.previousLeaderName; auctionEmit(room);
  });
  socket.on('auction:togglePause', () => { const room = auctionRooms[socket.data.auctionCode]; if (socket.data.auctionRole !== 'host' || !room) return;
    if (room.state === 'bidding') { auctionStop(room); room.pausedState = 'bidding'; room.state = 'paused'; }
    else if (room.state === 'paused') { room.state = 'bidding'; room.timer = setInterval(() => { if (room.timeLeft <= 0) auctionSell(room); else { room.timeLeft--; auctionEmit(room); } }, 1000); }
    auctionEmit(room);
  });
  socket.on('auction:sellNow', () => { const room = auctionRooms[socket.data.auctionCode]; if (socket.data.auctionRole === 'host') auctionSell(room); });
  socket.on('auction:revealSecret', () => { const room = auctionRooms[socket.data.auctionCode]; if (socket.data.auctionRole === 'host' && room) io.to(room.code).emit('auction:secret', { secret: room.currentLot?.secret || 'Секрет відсутній.' }); });
  socket.on('auction:nextLot', () => { const room = auctionRooms[socket.data.auctionCode]; if (socket.data.auctionRole === 'host' && room) { auctionStop(room); room.state = 'lobby'; room.currentLot = null; auctionEmit(room); } });
  socket.on('auction:finish', () => { const room = auctionRooms[socket.data.auctionCode]; if (socket.data.auctionRole === 'host' && room) { auctionStop(room); room.state = 'finished'; auctionEmit(room); } });
  socket.on('auction:reset', () => { const room = auctionRooms[socket.data.auctionCode]; if (socket.data.auctionRole === 'host' && room) { auctionStop(room); delete auctionRooms[room.code]; io.to(room.code).emit('auction:reset'); } });

  // --- Піксельна стіна ---
  function pixelCode() { let code; do code = String(1000 + Math.floor(Math.random()*9000)); while(pixelRooms[code]); return code; }
  function pixelNormalize(room) {
    const players = Object.values(room.players);
    const gps = players.filter(p => p.gpsOk);
    if (gps.length && gps.length === players.length) {
      const lats=gps.map(p=>p.lat), lngs=gps.map(p=>p.lng);
      const minLat=Math.min(...lats), maxLat=Math.max(...lats), minLng=Math.min(...lngs), maxLng=Math.max(...lngs);
      if (maxLat-minLat < 0.000001 && maxLng-minLng < 0.000001) gps.forEach(p=>{p.gpsOk=false;});
    }
    const ok = players.filter(p=>p.gpsOk);
    if (ok.length) {
      const minLat=Math.min(...ok.map(p=>p.lat)), maxLat=Math.max(...ok.map(p=>p.lat)), minLng=Math.min(...ok.map(p=>p.lng)), maxLng=Math.max(...ok.map(p=>p.lng));
      ok.forEach(p=>{p.nx=(maxLng-minLng)?(p.lng-minLng)/(maxLng-minLng):.5;p.ny=(maxLat-minLat)?(p.lat-minLat)/(maxLat-minLat):.5;});
    }
    const fallback=players.filter(p=>!p.gpsOk);
    fallback.forEach((p,i)=>{p.nx=fallback.length===1?.5:(i/(fallback.length-1));p.ny=fallback.length===1?.5:((i*0.618)%1);});
  }
  function pixelState(room) { pixelNormalize(room); return { players:Object.values(room.players).map(p=>({id:p.id,name:p.name,nx:p.nx,ny:p.ny,gpsOk:p.gpsOk})) }; }
  function pixelEmit(room) { const state=pixelState(room); io.to(room.code).emit('pixel:players',state); io.to(room.hostId).emit('pixel:players',state); }
  socket.on('pixel:createRoom', () => {
    if (!socket.data.authenticated) return socket.emit('pixel:error',{message:'Потрібна авторизація ведучого.'});
    const code=pixelCode(); pixelRooms[code]={code,hostId:socket.id,players:{},effect:{type:'solid',color:'#ffffff',strobeColor:'#ffffff',speed:8,teamCount:2,secretPlayerId:null,startedAt:Date.now()}};
    socket.join(code); socket.data.pixelRole='host'; socket.data.pixelCode=code; socket.emit('pixel:roomCreated',{code});
  });
  socket.on('pixel:join', ({code,name}) => {
    const roomCode=String(code||'').trim(), room=pixelRooms[roomCode]; if(!room)return socket.emit('pixel:error',{message:'Кімнату не знайдено.'});
    room.players[socket.id]={id:socket.id,name:String(name||'Гість').trim().slice(0,16)||'Гість',lat:0,lng:0,gpsOk:false,nx:Math.random(),ny:Math.random()};
    socket.join(roomCode); socket.data.pixelRole='player'; socket.data.pixelCode=roomCode;
    socket.emit('pixel:joined',{code:roomCode,effect:room.effect}); pixelEmit(room);
  });
  socket.on('pixel:updateLocation', ({lat,lng,accuracy,gpsOk=true}) => {
    const room=pixelRooms[socket.data.pixelCode], p=room&&room.players[socket.id]; if(!room||!p)return;
    p.lat=Number(lat)||0;p.lng=Number(lng)||0;p.accuracy=Number(accuracy)||0;p.gpsOk=!!gpsOk && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
    pixelEmit(room);
  });
  socket.on('pixel:effect', effect => { const room=pixelRooms[socket.data.pixelCode]; if(socket.data.pixelRole==='host'&&room){ room.effect={...room.effect,...effect,startedAt:Date.now()}; io.to(room.code).emit('pixel:effect',room.effect); } });
  socket.on('pixel:randomPick', () => { const room=pixelRooms[socket.data.pixelCode]; if(socket.data.pixelRole!=='host'||!room)return;
    const ids=Object.keys(room.players); if(!ids.length)return;
    room.effect={...room.effect,type:'secret_pixel',secretPlayerId:ids[Math.floor(Math.random()*ids.length)],startedAt:Date.now()};
    io.to(room.code).emit('pixel:effect',room.effect);
  });
  socket.on('pixel:syncTime', () => socket.emit('pixel:syncTimeResponse',{serverTime:Date.now()}));
  socket.on('pixel:reset', () => { const room=pixelRooms[socket.data.pixelCode]; if(socket.data.pixelRole==='host'&&room){room.effect={type:'solid',color:'#ffffff',strobeColor:'#ffffff',speed:8,teamCount:2,secretPlayerId:null,startedAt:Date.now()};io.to(room.code).emit('pixel:effect',room.effect);pixelEmit(room);} });

  socket.on('disconnect', () => {
    if (socket.data.auctionCode && auctionRooms[socket.data.auctionCode]) {
      const ar=auctionRooms[socket.data.auctionCode];
      if (socket.data.auctionRole==='host') { auctionStop(ar); delete auctionRooms[ar.code]; io.to(ar.code).emit('auction:error',{message:'Ведучий завершив кімнату.'}); }
      else { delete ar.players[socket.id]; auctionEmit(ar); }
    }
    if (socket.data.pixelCode && pixelRooms[socket.data.pixelCode]) {
      const pr=pixelRooms[socket.data.pixelCode];
      if (socket.data.pixelRole==='host') { delete pixelRooms[pr.code]; io.to(pr.code).emit('pixel:error',{message:'Ведучий завершив кімнату.'}); }
      else { delete pr.players[socket.id]; pixelEmit(pr); }
    }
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
      room.hostDisconnectedAt = Date.now();
      room.hostDisconnectTimer = setTimeout(() => {
        if (!rooms[roomCode] || rooms[roomCode].hostDisconnectedAt !== room.hostDisconnectedAt) return;
        clearRoomIntervals(room);
        io.to(roomCode).emit('player:error', { message: 'Ведучий завершив кімнату.' });
        delete rooms[roomCode];
      }, 120000);
    } else if (role === 'player') {
      const player = room.players[socket.id];
      if (player) delete room.players[socket.id];
      io.to(room.hostId).emit('host:playersUpdated', Object.values(room.players));
    }
  });
});

function shutdown() {
  clearInterval((global).__keepAliveInterval);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Сервер запущено на порту ${PORT}`);
});