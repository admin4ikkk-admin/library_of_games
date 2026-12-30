const { io } = require('socket.io-client');

const url = process.env.LOAD_TEST_URL || 'http://127.0.0.1:3000';
const password = process.env.LOAD_TEST_PASSWORD || 'Nakonechnyi2026!';
const botCount = Number(process.env.LOAD_TEST_BOTS || 100);
const scenario = process.argv[2] || 'all';
const existingRoomCode = process.env.LOAD_TEST_ROOM_CODE;
const raceMode = process.env.LOAD_TEST_RACE_MODE || 'solo';
const simulatedRunSeconds = Number(process.env.LOAD_TEST_SECONDS || 50);
const staggerMs = Number(process.env.LOAD_TEST_STAGGER_MS ?? 40);

function connect(options = {}) {
  return io(url, {
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    timeout: 15000,
    ...options
  });
}

function waitFor(socket, event, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${event}`)), timeout);
    socket.once(event, payload => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function authenticateHost() {
  const host = connect();
  await waitFor(host, 'connect');
  const success = waitFor(host, 'host:authSuccess');
  host.emit('host:auth', password);
  await success;
  return host;
}

async function authenticateShakeHost() {
  const host = connect();
  await waitFor(host, 'connect');
  const success = waitFor(host, 'host:authSuccess');
  host.emit('host:auth', password);
  await success;
  return host;
}

async function createRaceHost(mode) {
  const host = await authenticateHost();
  const created = waitFor(host, 'host:roomCreated');
  host.emit('host:createRoom', {
    mode,
    teamNames: mode === 'team' ? ['Команда 1', 'Команда 2', 'Команда 3', 'Команда 4', 'Команда 5'] : []
  });
  const room = await created;
  return { host, room };
}

async function joinRaceBots(roomCode, mode) {
  const bots = [];
  const joinedSet = new Set();
  const failedSet = new Set();

  for (let i = 0; i < botCount; i++) {
    const bot = connect();
    bots.push(bot);
    const name = `Bot ${i + 1}`;

    bot.on('connect_error', error => {
      failedSet.add(i);
      if (failedSet.size <= 3) console.error(`Bot ${i + 1} connection error:`, error.message);
    });
    bot.on('player:error', ({ message }) => {
      failedSet.add(i);
      if (failedSet.size <= 3) console.error(`Bot ${i + 1} join error:`, message);
    });
    bot.on('player:joined', () => {
      joinedSet.add(i);
    });

    const playerToken = `load-${i + 1}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    bot.once('connect', () => {
      if (mode === 'team') {
        bot.once('player:selectTeam', ({ roomCode: code, name: requestedName, teams }) => {
          const team = teams[i % teams.length];
          bot.emit('player:joinRoom', { roomCode: code, name: requestedName, teamId: team.id, playerToken });
        });
        bot.emit('player:joinRoom', { roomCode, name, playerToken });
      } else {
        bot.emit('player:joinRoom', { roomCode, name, playerToken });
      }
    });

    if (staggerMs > 0) await delay(staggerMs);
  }

  await waitUntil(() => joinedSet.size + failedSet.size >= botCount, 30000);
  const joined = joinedSet.size;
  const errors = failedSet.size;
  if (joined < botCount) {
    throw new Error(`Приєдналось ${joined}/${botCount} ботів; помилок/відмов: ${errors}.`);
  }
  return { bots, joined, errors };
}

async function waitUntil(check, timeout) {
  const started = Date.now();
  while (!check() && Date.now() - started < timeout) await delay(50);
}

async function raceScenario(mode) {
  if (existingRoomCode) {
    const { bots, joined, errors } = await joinRaceBots(existingRoomCode, mode);
    let packets = 0;
    let startedBots = 0;
    bots.forEach(bot => bot.on('race:started', () => { startedBots++; }));
    console.log(`Боти приєднані до кімнати ${existingRoomCode} (${joined}/${botCount}). Натисніть Старт у ведучому інтерфейсі.`);
    await waitUntil(() => startedBots > 0, 60000);
    if (startedBots === 0) throw new Error('Ведучий не запустив гонку або боти не отримали race:started.');

    const interval = setInterval(() => {
      bots.forEach((bot, i) => {
        if (bot.connected) {
          bot.emit('player:volume', 30 + (i % 70));
          packets++;
        }
      });
    }, 100);
    await delay(simulatedRunSeconds * 1000);
    clearInterval(interval);
    const result = {
      mode: 'race-existing-room',
      requestedBots: botCount,
      joined,
      joinErrors: errors,
      raceStartedBots: startedBots,
      disconnectedBots: bots.filter(bot => !bot.connected).length,
      volumePacketsSent: packets,
      roomCode: existingRoomCode
    };
    bots.forEach(bot => bot.disconnect());
    return result;
  }

  const { host, room } = await createRaceHost(mode);
  const { bots, joined, errors } = await joinRaceBots(room.roomCode, mode);
  await delay(500);

  const raceStarted = waitFor(host, 'race:started', 15000);
  host.emit('host:startRace', { duration: 30 });
  await raceStarted;

  let packets = 0;
  const interval = setInterval(() => {
    bots.forEach((bot, i) => {
      bot.emit('player:volume', 30 + (i % 70));
      packets++;
    });
  }, 100);

  await delay(simulatedRunSeconds * 1000);
  clearInterval(interval);
  await delay(500);

  const result = {
    mode,
    requestedBots: botCount,
    joined,
    joinErrors: errors,
    volumePacketsSent: packets,
    roomCode: room.roomCode
  };
  bots.forEach(bot => bot.disconnect());
  host.disconnect();
  return result;
}

async function shakeScenario() {
  if (existingRoomCode) {
    const bots = [];
    let joined = 0;
    let errors = 0;
    let packets = 0;
    let startedBots = 0;
    for (let i = 0; i < botCount; i++) {
      const bot = connect();
      bots.push(bot);
      bot.on('connect_error', error => {
        errors++;
        if (errors <= 3) console.error(`Shake bot ${i + 1} connection error:`, error.message);
      });
      bot.on('shake:error', ({ message }) => {
        errors++;
        if (errors <= 3) console.error(`Shake bot ${i + 1} join error:`, message);
      });
      bot.on('shake:joined', () => { joined++; });
      bot.on('shake:started', () => { startedBots++; });
      bot.once('connect', () => {
        bot.emit('shake:join', { code: existingRoomCode, name: `Shake Bot ${i + 1}` });
      });
    }
    await waitUntil(() => joined >= botCount || errors >= botCount, 30000);
    if (joined < botCount) {
      throw new Error(`Приєдналось ${joined}/${botCount} ботів трясучки; помилок/відмов: ${errors}.`);
    }
    console.log(`Боти приєднані до трясучки ${existingRoomCode} (${joined}/${botCount}). Натисніть Старт у ведучому інтерфейсі.`);
    await waitUntil(() => startedBots > 0, 60000);
    if (startedBots === 0) throw new Error('Ведучий не запустив трясучку або боти не отримали shake:started.');
    const interval = setInterval(() => {
      bots.forEach((bot, i) => {
        if (bot.connected) {
          bot.emit('shake:energy', (i * 7 + packets) % 101);
          packets++;
        }
      });
    }, 200);
    await delay(simulatedRunSeconds * 1000);
    clearInterval(interval);
    const result = {
      mode: 'shake-existing-room',
      requestedBots: botCount,
      joined,
      joinErrors: errors,
      shakeStartedBots: startedBots,
      disconnectedBots: bots.filter(bot => !bot.connected).length,
      energyPacketsSent: packets,
      roomCode: existingRoomCode
    };
    bots.forEach(bot => bot.disconnect());
    return result;
  }

  const host = await authenticateShakeHost();
  const created = waitFor(host, 'shake:roomCreated');
  host.emit('shake:createRoom', { duration: 30 });
  const room = await created;

  const bots = [];
  let joined = 0;
  let errors = 0;
  for (let i = 0; i < botCount; i++) {
    const bot = connect();
    bots.push(bot);
    bot.on('connect_error', () => { errors++; });
    bot.on('shake:error', () => { errors++; });
    bot.on('shake:joined', () => { joined++; });
    bot.emit('shake:join', { code: room.code, name: `Shake Bot ${i + 1}` });
  }

  await waitUntil(() => joined >= botCount || errors >= botCount, 15000);
  await delay(500);

  const started = waitFor(host, 'shake:started', 15000);
  host.emit('shake:start');
  await started;

  let packets = 0;
  const interval = setInterval(() => {
    bots.forEach((bot, i) => {
      bot.emit('shake:energy', (i * 7 + packets) % 101);
      packets++;
    });
  }, 200);

  await delay(simulatedRunSeconds * 1000);
  clearInterval(interval);
  await delay(500);

  const result = {
    mode: 'shake',
    requestedBots: botCount,
    joined,
    joinErrors: errors,
    energyPacketsSent: packets,
    roomCode: room.code
  };
  bots.forEach(bot => bot.disconnect());
  host.disconnect();
  return result;
}

async function run() {
  const scenarios = scenario === 'all'
    ? ['race-solo', 'race-team', 'shake']
    : [scenario];
  const results = [];

  for (const item of scenarios) {
    if (item === 'race-solo') results.push(await raceScenario(raceMode === 'team' ? 'team' : 'solo'));
    else if (item === 'race-team') results.push(await raceScenario('team'));
    else if (item === 'shake') results.push(await shakeScenario());
    else throw new Error(`Unknown scenario: ${item}`);
  }

  console.log(JSON.stringify(results, null, 2));
}

run().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
