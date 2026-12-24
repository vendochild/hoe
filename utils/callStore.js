const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const STORE_FILE = process.env.CALL_STORE_FILE
  || path.join(__dirname, '..', 'data', 'call-store.json');

function configKey(guildId, ownerId) {
  return `${guildId}:${ownerId}`;
}

let store;
let queue = Promise.resolve();

function serialized(action) {
  const result = queue.then(action);
  queue = result.catch(() => {});
  return result;
}

async function loadStore() {
  if (store) return store;

  try {
    const contents = await fs.readFile(STORE_FILE, 'utf8');
    const parsed = JSON.parse(contents);
    if (
      !parsed
      || typeof parsed !== 'object'
      || Array.isArray(parsed)
      || !parsed.calls
      || typeof parsed.calls !== 'object'
      || !parsed.configs
      || typeof parsed.configs !== 'object'
    ) {
      throw new TypeError('Call store must contain calls and configs objects.');
    }
    store = parsed;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    store = { calls: {}, configs: {} };
  }

  return store;
}

async function persist(nextStore) {
  const directory = path.dirname(STORE_FILE);
  const temporaryFile = `${STORE_FILE}.${process.pid}.${randomUUID()}.tmp`;
  await fs.mkdir(directory, { recursive: true });

  try {
    await fs.writeFile(temporaryFile, `${JSON.stringify(nextStore, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    await fs.rename(temporaryFile, STORE_FILE);
  } catch (error) {
    try {
      await fs.unlink(temporaryFile);
    } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') throw cleanupError;
    }
    throw error;
  }

  store = nextStore;
}

async function getCall(channelId) {
  return serialized(async () => {
    const current = await loadStore();
    const call = current.calls[channelId];
    return call ? structuredClone(call) : null;
  });
}

async function getCalls() {
  return serialized(async () => {
    const current = await loadStore();
    return Object.values(current.calls).map((call) => structuredClone(call));
  });
}

async function setCall(channelId, call) {
  return serialized(async () => {
    const current = await loadStore();
    const next = structuredClone(current);
    next.calls[channelId] = structuredClone(call);
    await persist(next);
  });
}

async function setCallAndConfig(channelId, call, guildId, ownerId, config) {
  return serialized(async () => {
    const current = await loadStore();
    const next = structuredClone(current);
    next.calls[channelId] = structuredClone(call);
    const key = configKey(guildId, ownerId);
    if (config) {
      next.configs[key] = structuredClone(config);
    } else {
      delete next.configs[key];
    }
    await persist(next);
  });
}

async function clearCall(channelId) {
  return serialized(async () => {
    const current = await loadStore();
    if (!current.calls[channelId]) return;

    const next = structuredClone(current);
    delete next.calls[channelId];
    await persist(next);
  });
}

async function getConfig(guildId, ownerId) {
  return serialized(async () => {
    const current = await loadStore();
    const config = current.configs[configKey(guildId, ownerId)];
    return config ? structuredClone(config) : null;
  });
}

async function setConfig(guildId, ownerId, config) {
  return serialized(async () => {
    const current = await loadStore();
    const next = structuredClone(current);
    next.configs[configKey(guildId, ownerId)] = structuredClone(config);
    await persist(next);
  });
}

module.exports = {
  getCall,
  getCalls,
  setCall,
  setCallAndConfig,
  clearCall,
  getConfig,
  setConfig,
};
