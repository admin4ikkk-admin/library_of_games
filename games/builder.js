const TEAM_META = [
  { name: 'Команда 1', color: '#00f3ff' },
  { name: 'Команда 2', color: '#ff007f' },
  { name: 'Команда 3', color: '#39ff14' },
  { name: 'Команда 4', color: '#ffd75a' },
  { name: 'Команда 5', color: '#a855f7' },
  { name: 'Команда 6', color: '#ff6600' }
];

const THEMES = {
  tree: [
    { key: 'shape', label: 'Форма ялинки', options: [{ id: 'classic', label: 'Класична' }, { id: 'wide', label: 'Пишна' }, { id: 'slim', label: 'Струнка' }, { id: 'tiered', label: 'Ярусна' }] },
    { key: 'foliageColor', label: 'Колір хвої', options: [{ id: '#1d7a46', label: 'Смарагд', color: '#1d7a46' }, { id: '#0f4c3a', label: 'Тайга', color: '#0f4c3a' }, { id: '#3b82b6', label: 'Блакитна', color: '#3b82b6' }, { id: '#00b894', label: 'Неон', color: '#00b894' }, { id: '#c59b27', label: 'Золота', color: '#c59b27' }] },
    { key: 'garland', label: 'Гірлянди', options: [{ id: 'warm', label: 'Теплі вогні' }, { id: 'neon', label: 'Неонова' }, { id: 'spiral', label: 'Спіраль' }, { id: 'none', label: 'Мінімал' }] },
    { key: 'ornaments', label: 'Іграшки', options: [{ id: 'red_gold', label: 'Червоно-золоті', color: '#ef4444' }, { id: 'blue_silver', label: 'Срібло-лід', color: '#60a5fa' }, { id: 'pink_white', label: 'Рожево-білі', color: '#f472b6' }, { id: 'mix', label: 'Мікс', color: '#a855f7' }] },
    { key: 'topper', label: 'Верхівка', options: [{ id: 'star', label: 'Зірка' }, { id: 'crown', label: 'Корона' }, { id: 'heart', label: 'Серце' }, { id: 'bow', label: 'Бант' }] },
    { key: 'gifts', label: 'Під ялинкою', options: [{ id: 'classic', label: 'Класичні коробки' }, { id: 'pastel', label: 'Пастельні' }, { id: 'festive', label: 'Багато подарунків' }, { id: 'snowman', label: 'Сніговичок' }] }
  ],
  house: [
    { key: 'roof', label: 'Дах', options: [{ id: 'gable', label: 'Двосхилий' }, { id: 'hip', label: 'Шатровий' }, { id: 'mansard', label: 'Мансарда' }, { id: 'modern', label: 'Модерн' }] },
    { key: 'roofColor', label: 'Колір даху', options: [{ id: '#9b1c31', label: 'Бордо', color: '#9b1c31' }, { id: '#334155', label: 'Графіт', color: '#334155' }, { id: '#0f766e', label: 'Бірюза', color: '#0f766e' }, { id: '#b45309', label: 'Теракот', color: '#b45309' }, { id: '#c59a27', label: 'Золото', color: '#c59a27' }] },
    { key: 'walls', label: 'Стіни', options: [{ id: 'plaster', label: 'Штукатурка' }, { id: 'brick', label: 'Цегла' }, { id: 'wood', label: 'Брус' }, { id: 'stone', label: 'Камінь' }] },
    { key: 'wallColor', label: 'Колір стін', options: [{ id: '#f4e6d0', label: 'Крем', color: '#f4e6d0' }, { id: '#cfe4f7', label: 'Небесний', color: '#cfe4f7' }, { id: '#d4f0e2', label: 'М’ята', color: '#d4f0e2' }, { id: '#f9dac4', label: 'Персик', color: '#f9dac4' }, { id: '#e5d9f5', label: 'Лаванда', color: '#e5d9f5' }] },
    { key: 'door', label: 'Двері', options: [{ id: 'arch', label: 'Аркові' }, { id: 'double', label: 'Подвійні' }, { id: 'modern', label: 'Сучасні' }, { id: 'wreath', label: 'З вінком' }] },
    { key: 'windows', label: 'Вікна і декор', options: [{ id: 'classic', label: 'Класичні' }, { id: 'panoramic', label: 'Панорамні' }, { id: 'flowers', label: 'З квітами' }, { id: 'lights', label: 'З гірляндою' }] }
  ]
};

module.exports = function registerBuilder(io) {
  const rooms = {};

  function genCode() {
    let code;
    do code = String(1000 + Math.floor(Math.random() * 9000));
    while (rooms[code]);
    return code;
  }

  function defaultConfig(theme) {
    const cfg = {};
    THEMES[theme].forEach(p => { cfg[p.key] = p.options[0].id; });
    return cfg;
  }

  function clearTimer(room) {
    if (room.timer) { clearInterval(room.timer); room.timer = null; }
  }

  function publicState(room) {
    return {
      code: room.code,
      state: room.state,
      theme: room.theme,
      voteMode: room.voteMode,
      duration: room.duration,
      timeLeft: room.timeLeft,
      parts: THEMES[room.theme],
      teams: Object.values(room.teams).map(t => ({
        id: t.id,
        name: t.name,
        color: t.color,
        config: t.config,
        votes: t.votes,
        memberCount: Object.values(room.players).filter(p => p.teamId === t.id).length,
        members: Object.values(room.players).filter(p => p.teamId === t.id).map(p => ({ id: p.id, name: p.name, roles: p.roles }))
      }))
    };
  }

  function emitState(room) {
    io.to(room.code).emit('builder:state', publicState(room));
  }

  function enterVoting(room) {
    clearTimer(room);
    room.state = room.voteMode === 'host' ? 'host_pick' : 'voting';
    emitState(room);
  }

  io.on('connection', (socket) => {
    socket.on('builder:createRoom', ({ theme = 'tree', teamCount = 3, duration = 60, voteMode = 'guests' } = {}) => {
      if (!socket.data.authenticated) {
        return socket.emit('builder:error', { message: 'Потрібна авторизація ведучого.' });
      }
      const code = genCode();
      const safeTheme = theme === 'house' ? 'house' : 'tree';
      const safeCount = Math.max(2, Math.min(6, Number(teamCount) || 3));
      const safeDur = [45, 60, 90, 120].includes(Number(duration)) ? Number(duration) : 60;
      const safeVote = voteMode === 'host' ? 'host' : 'guests';
      const teams = {};
      for (let i = 0; i < safeCount; i++) {
        const id = `t${i + 1}`;
        teams[id] = { id, name: TEAM_META[i].name, color: TEAM_META[i].color, config: defaultConfig(safeTheme), votes: 0 };
      }
      rooms[code] = {
        code, hostId: socket.id, state: 'lobby', theme: safeTheme, voteMode: safeVote,
        duration: safeDur, timeLeft: safeDur, teams, players: {}, timer: null
      };
      socket.join(code);
      socket.data.builderRole = 'host';
      socket.data.builderCode = code;
      socket.emit('builder:roomCreated', publicState(rooms[code]));
    });

    socket.on('builder:join', ({ code, name, teamId } = {}) => {
      const roomCode = String(code || '').trim();
      const room = rooms[roomCode];
      const cleanName = String(name || '').trim().slice(0, 16);
      if (!room) return socket.emit('builder:error', { message: 'Кімнату не знайдено.' });
      if (!cleanName) return socket.emit('builder:error', { message: 'Введи ім’я.' });

      let targetTeam = teamId && room.teams[teamId] ? room.teams[teamId] : null;
      if (!targetTeam && teamId === 'auto') {
        targetTeam = Object.values(room.teams).sort((a, b) => {
          const ca = Object.values(room.players).filter(p => p.teamId === a.id).length;
          const cb = Object.values(room.players).filter(p => p.teamId === b.id).length;
          return ca - cb;
        })[0];
      }
      if (!targetTeam) {
        return socket.emit('builder:pickTeam', {
          code: roomCode,
          name: cleanName,
          teams: Object.values(room.teams).map(t => ({ id: t.id, name: t.name, color: t.color }))
        });
      }

      room.players[socket.id] = { id: socket.id, name: cleanName, teamId: targetTeam.id, roles: [], votedTeamId: null };
      socket.join(roomCode);
      socket.data.builderRole = 'player';
      socket.data.builderCode = roomCode;
      socket.emit('builder:joined', { ...publicState(room), me: room.players[socket.id] });
      emitState(room);
    });

    socket.on('builder:start', () => {
      const room = rooms[socket.data.builderCode];
      if (socket.data.builderRole !== 'host' || !room || room.state !== 'lobby') return;
      const parts = THEMES[room.theme];
      Object.values(room.teams).forEach(t => {
        t.config = defaultConfig(room.theme);
        t.votes = 0;
        const members = Object.values(room.players).filter(p => p.teamId === t.id);
        members.forEach(m => { m.roles = []; m.votedTeamId = null; });
        if (members.length > 0) {
          parts.forEach((part, idx) => {
            members[idx % members.length].roles.push(part.key);
          });
          // Якщо гравців більше за частини — даємо решті спільну роль
          members.forEach((m, idx) => {
            if (!m.roles.length) m.roles.push(parts[idx % parts.length].key);
          });
        }
      });

      room.timeLeft = room.duration;
      room.state = 'building';
      clearTimer(room);
      io.to(room.code).emit('builder:started', publicState(room));
      room.timer = setInterval(() => {
        if (!rooms[room.code] || room.state !== 'building') return clearTimer(room);
        room.timeLeft -= 1;
        io.to(room.code).emit('builder:timer', { timeLeft: Math.max(0, room.timeLeft) });
        if (room.timeLeft <= 0) enterVoting(room);
      }, 1000);
    });

    socket.on('builder:updatePart', ({ partKey, optionId } = {}) => {
      const room = rooms[socket.data.builderCode];
      const player = room && room.players[socket.id];
      if (!room || !player || room.state !== 'building') return;
      const team = room.teams[player.teamId];
      const part = THEMES[room.theme].find(p => p.key === partKey);
      if (!team || !part || !part.options.some(o => o.id === optionId)) return;

      const hasOwner = Object.values(room.players).some(p => p.teamId === team.id && p.roles.includes(partKey));
      if (hasOwner && !player.roles.includes(partKey)) return;

      team.config[partKey] = optionId;
      io.to(room.code).emit('builder:teamUpdated', {
        teamId: team.id,
        partKey,
        optionId,
        config: team.config,
        byName: player.name
      });
    });

    socket.on('builder:toVoting', () => {
      const room = rooms[socket.data.builderCode];
      if (socket.data.builderRole === 'host' && room && room.state === 'building') enterVoting(room);
    });

    socket.on('builder:vote', ({ teamId } = {}) => {
      const room = rooms[socket.data.builderCode];
      const player = room && room.players[socket.id];
      if (!room || !player || room.state !== 'voting' || !room.teams[teamId]) return;
      if (Object.keys(room.teams).length > 1 && player.teamId === teamId) {
        return socket.emit('builder:error', { message: 'Не можна голосувати за власну команду.' });
      }
      player.votedTeamId = teamId;
      Object.values(room.teams).forEach(t => {
        t.votes = Object.values(room.players).filter(p => p.votedTeamId === t.id).length;
      });
      emitState(room);
    });

    socket.on('builder:finish', ({ winnerTeamId } = {}) => {
      const room = rooms[socket.data.builderCode];
      if (socket.data.builderRole !== 'host' || !room) return;
      clearTimer(room);
      const sorted = Object.values(room.teams).sort((a, b) => b.votes - a.votes);
      const winner = (winnerTeamId && room.teams[winnerTeamId]) ? room.teams[winnerTeamId] : sorted[0];
      room.state = 'finished';
      io.to(room.code).emit('builder:finished', {
        winnerTeamId: winner ? winner.id : null,
        state: publicState(room)
      });
    });

    socket.on('builder:reset', () => {
      const room = rooms[socket.data.builderCode];
      if (socket.data.builderRole !== 'host' || !room) return;
      clearTimer(room);
      Object.values(room.teams).forEach(t => { t.config = defaultConfig(room.theme); t.votes = 0; });
      Object.values(room.players).forEach(p => { p.roles = []; p.votedTeamId = null; });
      room.state = 'lobby';
      room.timeLeft = room.duration;
      emitState(room);
    });

    socket.on('disconnect', () => {
      const code = socket.data.builderCode;
      const room = code ? rooms[code] : null;
      if (!room) return;
      if (socket.data.builderRole === 'host') {
        clearTimer(room);
        io.to(code).emit('builder:error', { message: 'Ведучий завершив кімнату.' });
        delete rooms[code];
      } else if (room.players[socket.id]) {
        delete room.players[socket.id];
        emitState(room);
      }
    });
  });
};