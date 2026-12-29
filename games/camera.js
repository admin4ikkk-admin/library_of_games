const DEFAULT_PROMPTS = [
  'Найщиріший подив',
  'Зобрази боса в понеділок зранку',
  'Коли сказали, що завтра вихідний',
  'Обличчя людини, яка виграла мільйон',
  'Коли побачив рахунок у ресторані',
  'Святковий настрій на максимум!'
];

const MAX_PHOTOS = 120;
const MAX_DATAURL_LEN = 380000; // ~270 КБ jpeg після стиснення на клієнті

module.exports = function registerCamera(io) {
  const rooms = {};

  function genCode() {
    let code;
    do code = String(1000 + Math.floor(Math.random() * 9000));
    while (rooms[code]);
    return code;
  }

  function serializePhoto(p) {
    return {
      id: p.id,
      playerId: p.playerId,
      playerName: p.playerName,
      dataUrl: p.dataUrl,
      likes: p.likes,
      createdAt: p.createdAt
    };
  }

  function publicState(room) {
    return {
      code: room.code,
      state: room.state,
      mode: room.mode,
      prompt: room.prompt,
      prompts: DEFAULT_PROMPTS,
      playerCount: Object.keys(room.players).length,
      photoCount: room.photos.length,
      players: Object.values(room.players).map(p => ({ id: p.id, name: p.name, submitted: !!p.photoId }))
    };
  }

  function emitState(room) {
    io.to(room.code).emit('camera:state', publicState(room));
  }

  io.on('connection', (socket) => {
    socket.on('camera:createRoom', ({ mode = 'stream', prompt = '' } = {}) => {
      if (!socket.data.authenticated) {
        return socket.emit('camera:error', { message: 'Потрібна авторизація ведучого.' });
      }
      const code = genCode();
      const safeMode = mode === 'single' ? 'single' : 'stream';
      const safePrompt = String(prompt || '').trim().slice(0, 120) || DEFAULT_PROMPTS[0];
      rooms[code] = {
        code,
        hostId: socket.id,
        state: 'lobby', // lobby | capturing | voting | results
        mode: safeMode, // stream | single
        prompt: safePrompt,
        players: {},
        photos: []
      };
      socket.join(code);
      socket.data.cameraRole = 'host';
      socket.data.cameraCode = code;
      socket.emit('camera:roomCreated', publicState(rooms[code]));
    });

    socket.on('camera:join', ({ code, name } = {}) => {
      const roomCode = String(code || '').trim();
      const room = rooms[roomCode];
      const cleanName = String(name || '').trim().slice(0, 16);
      if (!room) return socket.emit('camera:error', { message: 'Кімнату не знайдено.' });
      if (!cleanName) return socket.emit('camera:error', { message: 'Введи ім’я.' });

      room.players[socket.id] = { id: socket.id, name: cleanName, photoId: null };
      socket.join(roomCode);
      socket.data.cameraRole = 'player';
      socket.data.cameraCode = roomCode;

      socket.emit('camera:joined', {
        ...publicState(room),
        me: room.players[socket.id],
        photos: (room.state === 'voting' || room.state === 'results')
          ? room.photos.map(serializePhoto)
          : []
      });
      emitState(room);
    });

    socket.on('camera:setPrompt', ({ prompt } = {}) => {
      const room = rooms[socket.data.cameraCode];
      if (socket.data.cameraRole !== 'host' || !room) return;
      const clean = String(prompt || '').trim().slice(0, 120);
      if (!clean) return;
      room.prompt = clean;
      emitState(room);
    });

    socket.on('camera:startCapture', ({ prompt } = {}) => {
      const room = rooms[socket.data.cameraCode];
      if (socket.data.cameraRole !== 'host' || !room) return;
      if (prompt) room.prompt = String(prompt).trim().slice(0, 120) || room.prompt;
      room.photos = [];
      Object.values(room.players).forEach(p => { p.photoId = null; });
      room.state = 'capturing';
      io.to(room.code).emit('camera:photosReset');
      emitState(room);
    });

    socket.on('camera:submitPhoto', ({ dataUrl } = {}) => {
      const room = rooms[socket.data.cameraCode];
      const player = room && room.players[socket.id];
      if (!room || socket.data.cameraRole !== 'player' || !player) return;
      if (room.state !== 'capturing') {
        return socket.emit('camera:error', { message: 'Прийом фото зараз закрито.' });
      }
      const raw = String(dataUrl || '');
      if (!/^data:image\/(jpeg|webp);base64,/.test(raw) || raw.length > MAX_DATAURL_LEN) {
        return socket.emit('camera:error', { message: 'Некоректний або завеликий формат фото.' });
      }

      const existingIdx = room.photos.findIndex(p => p.playerId === socket.id);
      if (existingIdx !== -1) room.photos.splice(existingIdx, 1);
      if (room.photos.length >= MAX_PHOTOS) {
        return socket.emit('camera:error', { message: 'Досягнуто ліміт фото у мозаїці.' });
      }

      const photo = {
        id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        playerId: socket.id,
        playerName: player.name,
        dataUrl: raw,
        likes: 0,
        likedBy: new Set(),
        createdAt: Date.now()
      };
      room.photos.push(photo);
      player.photoId = photo.id;

      io.to(room.hostId).emit('camera:photoAdded', serializePhoto(photo));
      socket.emit('camera:photoAccepted', { photoId: photo.id });
      emitState(room);
    });

    socket.on('camera:removePhoto', ({ photoId } = {}) => {
      const room = rooms[socket.data.cameraCode];
      if (socket.data.cameraRole !== 'host' || !room) return;
      const idx = room.photos.findIndex(p => p.id === photoId);
      if (idx === -1) return;
      const [removed] = room.photos.splice(idx, 1);
      if (room.players[removed.playerId]) room.players[removed.playerId].photoId = null;
      io.to(room.code).emit('camera:photoRemoved', { photoId });
      emitState(room);
    });

    socket.on('camera:startVoting', () => {
      const room = rooms[socket.data.cameraCode];
      if (socket.data.cameraRole !== 'host' || !room) return;
      if (!room.photos.length) return socket.emit('camera:error', { message: 'Ще немає жодного фото!' });
      room.state = 'voting';
      emitState(room);
      io.to(room.code).emit('camera:photosBulk', { photos: room.photos.map(serializePhoto) });
    });

    socket.on('camera:like', ({ photoId } = {}) => {
      const room = rooms[socket.data.cameraCode];
      const player = room && room.players[socket.id];
      if (!room || socket.data.cameraRole !== 'player' || !player || room.state !== 'voting') return;
      const photo = room.photos.find(p => p.id === photoId);
      if (!photo) return;

      const now = Date.now();
      if (!socket.data.camLikeWin || now - socket.data.camLikeWin.start >= 1000) {
        socket.data.camLikeWin = { start: now, count: 0 };
      }
      socket.data.camLikeWin.count += 1;
      if (socket.data.camLikeWin.count > 12) return;

      if (room.mode === 'single') {
        if (photo.likedBy.has(socket.id)) return;
        photo.likedBy.add(socket.id);
      }
      photo.likes += 1;
      io.to(room.code).emit('camera:likeUpdate', {
        photoId: photo.id,
        likes: photo.likes,
        byName: player.name
      });
    });

    socket.on('camera:finish', () => {
      const room = rooms[socket.data.cameraCode];
      if (socket.data.cameraRole !== 'host' || !room) return;
      room.state = 'results';
      const ranking = [...room.photos]
        .sort((a, b) => b.likes - a.likes || a.createdAt - b.createdAt)
        .map(serializePhoto);
      emitState(room);
      io.to(room.code).emit('camera:results', { top: ranking.slice(0, 3), total: ranking.length });
    });

    socket.on('camera:reset', () => {
      const room = rooms[socket.data.cameraCode];
      if (socket.data.cameraRole !== 'host' || !room) return;
      room.photos = [];
      Object.values(room.players).forEach(p => { p.photoId = null; });
      room.state = 'lobby';
      io.to(room.code).emit('camera:photosReset');
      emitState(room);
    });

    socket.on('disconnect', () => {
      const code = socket.data.cameraCode;
      const room = code ? rooms[code] : null;
      if (!room) return;
      if (socket.data.cameraRole === 'host') {
        io.to(code).emit('camera:error', { message: 'Ведучий завершив кімнату.' });
        delete rooms[code];
      } else if (room.players[socket.id]) {
        delete room.players[socket.id];
        emitState(room);
      }
    });
  });
};