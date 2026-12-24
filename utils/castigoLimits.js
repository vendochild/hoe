const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const LIMIT = 7;
const WINDOW_MS = 60 * 60 * 1000;
const DATA_FILE = process.env.CASTIGO_LIMITS_FILE
  || path.join(__dirname, '..', 'data', 'castigo-usage.json');

let records;
let queue = Promise.resolve();

async function loadRecords() {
  if (records) return records;

  let contents;
  try {
    contents = await fs.readFile(DATA_FILE, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      records = {};
      return records;
    }
    throw error;
  }

  const parsed = JSON.parse(contents);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('Castigo usage data must be a JSON object.');
  }

  for (const [userId, record] of Object.entries(parsed)) {
    if (
      !/^\d{17,20}$/.test(userId)
      || !record
      || !Number.isSafeInteger(record.startedAt)
      || !Number.isInteger(record.count)
      || record.count < 1
      || record.count > LIMIT
    ) {
      throw new TypeError(`Invalid castigo usage record for user ${userId}.`);
    }
  }

  records = parsed;
  return records;
}

async function saveRecords(nextRecords) {
  const directory = path.dirname(DATA_FILE);
  const temporaryFile = `${DATA_FILE}.${process.pid}.${randomUUID()}.tmp`;
  await fs.mkdir(directory, { recursive: true });

  try {
    await fs.writeFile(temporaryFile, `${JSON.stringify(nextRecords, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    await fs.rename(temporaryFile, DATA_FILE);
  } catch (error) {
    try {
      await fs.unlink(temporaryFile);
    } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') throw cleanupError;
    }
    throw error;
  }

  records = nextRecords;
}

function serialized(action) {
  const result = queue.then(action);
  queue = result.catch(() => {});
  return result;
}

async function consume(userId, now = Date.now()) {
  if (!/^\d{17,20}$/.test(userId)) {
    throw new TypeError('A valid Discord user ID is required.');
  }
  if (!Number.isSafeInteger(now) || now < 0) {
    throw new TypeError('The current time must be a non-negative integer.');
  }

  return serialized(async () => {
    const currentRecords = await loadRecords();
    const existing = currentRecords[userId];
    let record = existing;

    if (!record || now < record.startedAt || now - record.startedAt >= WINDOW_MS) {
      record = { startedAt: now, count: 0 };
    }

    const resetAt = record.startedAt + WINDOW_MS;
    if (record.count >= LIMIT) {
      return {
        allowed: false,
        count: record.count,
        resetAt,
        remainingMs: Math.max(0, resetAt - now),
      };
    }

    const nextRecords = Object.fromEntries(
      Object.entries(currentRecords).filter(([, value]) => (
        now >= value.startedAt && now - value.startedAt < WINDOW_MS
      )),
    );
    const nextRecord = { ...record, count: record.count + 1 };
    nextRecords[userId] = nextRecord;
    await saveRecords(nextRecords);

    return {
      allowed: true,
      count: nextRecord.count,
      resetAt,
      remainingMs: Math.max(0, resetAt - now),
    };
  });
}

module.exports = {
  LIMIT,
  WINDOW_MS,
  consume,
};
