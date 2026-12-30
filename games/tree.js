const crypto = require('crypto');

const MAX_ORNAMENTS = 150;
const MAX_DATAURL_LEN = 350000; // ~260 КБ у base64 (із запасом для 256x256 JPEG/PNG)
const HOST_GRACE_MS = 10 * 60 * 1000;
const UPLOAD_COOLDOWN_MS = 1200;

const ALLOWED_COLORS = new Set([
  '#ffd75a',
  '#ff3b5c',
  '#2de38b',
  '#00f3ff',
  '#e2f1ff',
  '#ff4fd8'
]);
const DEFAULT_COLOR = '#ffd75a';

module.exports = function registerTree(io) {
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

  function safeColor(color) {
    const c = String(color || '').trim().toLowerCase();
    return ALLOWED_COLORS.has(c) ? c : DEFAULT_COLOR;
  }

  function serializeOrnament(o) {
    return {
      id: o.id,
      name: o.name,
      wish: o.wish,
      color: o.color,
      dataUrl: o.dataUrl,
      createdAt: o.createdAt
    };
  }

  function scheduleStats(room) {
    if (room.statsTimer) return;
    room.statsTimer = setTimeout(() => {
      room.statsTimer = null;
      if (!rooms[room.code]) return;
      io.to(room.code).emit('tree:stats', {
        count: room.ornaments.length,
        max: MAX_ORNAMENTS
      });
    }, 250);
  }

  function cleanupRoom(code) {
    const room = rooms[code];
    if (!room) return;
    if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
    if (room.statsTimer) clearTimeout(room.statsTimer);
    delete rooms[code];
  }

  function emitRoomState(socket, room) {
    socket.emit('tree:roomState', {
      code: room.code,
      hostToken: room.hostToken,
      lit: room.lit,
      max: MAX_ORNAMENTS,
      ornaments: room.ornaments.map(serializeOrnament)
    });
  }

  io.on('connection', (socket) => {
    socket.on('tree:createRoom', () => {
      if (!socket.data.authenticated) {
        return socket.emit('tree:error', { message: 'Потрібна авторизація ведучого.' });
      }

      if (socket.data.treeRole === 'host' && socket.data.treeCode) {
        cleanupRoom(socket.data.treeCode);
      }

      const code = genCode();
      const room = {
        code,
        hostId: socket.id,
        hostToken: genToken(),
        lit: false,
        ornaments: [],
        cleanupTimer: null,
        statsTimer: null
      };
      rooms[code] = room;
      socket.join(code);
      socket.data.treeRole = 'host';
      socket.data.treeCode = code;
      emitRoomState(socket, room);
    });

    socket.on('tree:resumeHost', ({ code, hostToken } = {}) => {
      if (!socket.data.authenticated) {
        return socket.emit('tree:error', { message: 'Потрібна авторизація ведучого.' });
      }
      const roomCode = String(code || '').trim();
      const room = rooms[roomCode];
      if (!room || !hostToken || room.hostToken !== String(hostToken)) {
        return socket.emit('tree:resumeFailed');
      }
      if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = null;
      }
      room.hostId = socket.id;
      socket.join(roomCode);
      socket.data.treeRole = 'host';
      socket.data.treeCode = roomCode;
      emitRoomState(socket, room);
    });

    socket.on('tree:join', ({ code, playerToken } = {}) => {
      const roomCode = String(code || '').trim();
      const room = rooms[roomCode];
      if (!room) {
        return socket.emit('tree:error', { message: 'Кімнату не знайдено. Перевір код або відскануй QR заново.' });
      }
      const token = String(playerToken || '').trim().slice(0, 80);
      socket.join(roomCode);
      socket.data.treeRole = 'player';
      socket.data.treeCode = roomCode;

      let myOrnament = null;
      if (token) {
        const found = room.ornaments.find(o => o.playerToken === token);
        if (found) {
          found.playerSocketId = socket.id;
          myOrnament = serializeOrnament(found);
        }
      }

      socket.emit('tree:joined', {
        code: room.code,
        count: room.ornaments.length,
        max: MAX_ORNAMENTS,
        lit: room.lit,
        myOrnament
      });
    });

    socket.on('tree:upload', ({ code, name, wish, color, dataUrl, playerToken } = {}) => {
      const roomCode = String(code || socket.data.treeCode || '').trim();
      const room = rooms[roomCode];
      if (!room) {
        return socket.emit('tree:error', { message: 'Кімнату не знайдено.' });
      }

      const now = Date.now();
      if (socket.data.treeLastUpload && now - socket.data.treeLastUpload < UPLOAD_COOLDOWN_MS) {
        return socket.emit('tree:error', { message: 'Зачекай секунду перед повторною відправкою.' });
      }

      const cleanName = String(name || '').trim().slice(0, 12);
      if (!cleanName) {
        return socket.emit('tree:error', { message: 'Введи свій нік.' });
      }

      const cleanWish = String(wish || '').trim().replace(/\s+/g, ' ').slice(0, 45);
      const cleanColor = safeColor(color);
      const raw = String(dataUrl || '').trim();
      const mimeMatch = raw.match(/^data:image\/(jpeg|jpg|webp|png);base64,/i);

      if (!mimeMatch) {
        const prefix = raw.slice(0, 32).replace(/[^a-zA-Z0-9:;/_.,-]/g, '');
        return socket.emit('tree:error', {
          message: `Непідтримуваний формат фото (${prefix || 'порожньо'}).`
        });
      }
      if (raw.length > MAX_DATAURL_LEN) {
        return socket.emit('tree:error', {
          message: `Фото завелике (${Math.round(raw.length / 1024)} КБ / макс. ${Math.round(MAX_DATAURL_LEN / 1024)} КБ).`
        });
      }

      const token = String(playerToken || '').trim().slice(0, 80) || genToken();
      socket.data.treeLastUpload = now;
      socket.join(roomCode);
      socket.data.treeRole = 'player';
      socket.data.treeCode = roomCode;

      const existing = room.ornaments.find(o => o.playerToken === token);
      let replaced = false;
      let ornament;

      if (existing) {
        existing.playerSocketId = socket.id;
        existing.name = cleanName;
        existing.wish = cleanWish;
        existing.color = cleanColor;
        existing.dataUrl = raw;
        existing.createdAt = now;
        ornament = existing;
        replaced = true;
      } else {
        if (room.ornaments.length >= MAX_ORNAMENTS) {
          return socket.emit('tree:error', { message: 'На ялинці вже всі 150 місць зайняті!' });
        }
        ornament = {
          id: `orn-${now}-${crypto.randomBytes(3).toString('hex')}`,
          playerToken: token,
          playerSocketId: socket.id,
          name: cleanName,
          wish: cleanWish,
          color: cleanColor,
          dataUrl: raw,
          createdAt: now
        };
        room.ornaments.push(ornament);
      }

      const pub = serializeOrnament(ornament);
      if (room.hostId) {
        io.to(room.hostId).emit('tree:ornamentAdded', { ornament: pub, replaced });
      }
      socket.emit('tree:uploaded', { ornament: pub, playerToken: token, replaced });
      scheduleStats(room);
    });

    socket.on('tree:toggleLights', ({ lit } = {}) => {
      const room = rooms[socket.data.treeCode];
      if (socket.data.treeRole !== 'host' || !room) return;
      room.lit = typeof lit === 'boolean' ? lit : !room.lit;
      io.to(room.code).emit('tree:lights', { lit: room.lit });
    });

    socket.on('tree:removeOrnament', ({ ornamentId } = {}) => {
      const room = rooms[socket.data.treeCode];
      if (socket.data.treeRole !== 'host' || !room) return;
      const idx = room.ornaments.findIndex(o => o.id === ornamentId);
      if (idx === -1) return;
      const [removed] = room.ornaments.splice(idx, 1);

      io.to(room.hostId).emit('tree:ornamentRemoved', { ornamentId });
      if (removed.playerSocketId) {
        io.to(removed.playerSocketId).emit('tree:removed');
      }
      scheduleStats(room);
    });

    socket.on('tree:clearAll', () => {
      const room = rooms[socket.data.treeCode];
      if (socket.data.treeRole !== 'host' || !room) return;
      room.ornaments = [];
      io.to(room.code).emit('tree:cleared');
      scheduleStats(room);
    });

    socket.on('disconnect', () => {
      if (socket.data.treeRole === 'host' && socket.data.treeCode) {
        const room = rooms[socket.data.treeCode];
        if (room && room.hostId === socket.id) {
          room.hostId = null;
          room.cleanupTimer = setTimeout(() => cleanupRoom(room.code), HOST_GRACE_MS);
        }
      }
    });
  });
};