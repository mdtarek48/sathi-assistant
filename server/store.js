import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import webpush from 'web-push';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');

let pgPool = null;
let cloudEnabled = false;
let cachedDb = null;
let pgWriteQueue = Promise.resolve();

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function defaultState() {
  const vapidKeys = webpush.generateVAPIDKeys();
  return {
    vapidKeys,
    reminders: [],
    notes: [],
    subscriptions: [],
    settings: {
      geminiApiKey: process.env.GEMINI_API_KEY || '',
      ntfyTopic: process.env.NTFY_TOPIC || '',
      telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
      telegramChatId: process.env.TELEGRAM_CHAT_ID || '',
      voiceName: 'Leda'
    }
  };
}

function normalizeDb(parsed) {
  const data = parsed && typeof parsed === 'object' ? { ...parsed } : defaultState();
  if (!data.vapidKeys?.publicKey || !data.vapidKeys?.privateKey) {
    data.vapidKeys = webpush.generateVAPIDKeys();
  }
  data.reminders = Array.isArray(data.reminders) ? data.reminders : [];
  data.notes = Array.isArray(data.notes) ? data.notes : [];
  data.subscriptions = Array.isArray(data.subscriptions) ? data.subscriptions : [];
  const saved = data.settings || {};
  data.settings = {
    geminiApiKey: saved.geminiApiKey || process.env.GEMINI_API_KEY || '',
    ntfyTopic: saved.ntfyTopic || process.env.NTFY_TOPIC || '',
    telegramBotToken: saved.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '',
    telegramChatId: saved.telegramChatId || process.env.TELEGRAM_CHAT_ID || '',
    voiceName: 'Leda'
  };
  return data;
}

function readLocalFileDb() {
  ensureDataDir();
  if (!fs.existsSync(DB_PATH)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    return normalizeDb(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeLocalFileDb(db) {
  ensureDataDir();
  const json = JSON.stringify(db, null, 2);
  const tmpPath = `${DB_PATH}.tmp`;
  try {
    fs.writeFileSync(tmpPath, json, 'utf8');
    fs.renameSync(tmpPath, DB_PATH);
  } catch {
    fs.writeFileSync(DB_PATH, json, 'utf8');
  }
}

export async function initStore() {
  const localDb = readLocalFileDb();
  const dbUrl = (process.env.DATABASE_URL || '').trim();

  if (dbUrl) {
    try {
      const isLocalPg = /localhost|127\.0\.0\.1/i.test(dbUrl);
      pgPool = new pg.Pool({
        connectionString: dbUrl,
        ssl: isLocalPg ? false : { rejectUnauthorized: false },
        max: 5,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 8000
      });

      await pgPool.query(`
        CREATE TABLE IF NOT EXISTS app_state (
          id TEXT PRIMARY KEY,
          data JSONB NOT NULL,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);

      const res = await pgPool.query('SELECT data FROM app_state WHERE id = $1', ['main']);
      if (res.rows.length > 0 && res.rows[0]?.data) {
        cachedDb = normalizeDb(res.rows[0].data);
      } else {
        cachedDb = localDb || defaultState();
        await pgPool.query(
          `INSERT INTO app_state (id, data, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
          ['main', JSON.stringify(cachedDb)]
        );
      }

      cloudEnabled = true;
      writeLocalFileDb(cachedDb);
      console.log('Cloud PostgreSQL storage connected (app_state).');
      return cachedDb;
    } catch (err) {
      console.error('PostgreSQL init failed, falling back to local db.json:', err?.message || err);
      pgPool = null;
      cloudEnabled = false;
    }
  }

  cachedDb = localDb || defaultState();
  writeLocalFileDb(cachedDb);
  return cachedDb;
}

export function isCloudDbActive() {
  return cloudEnabled;
}

export function loadDb() {
  if (cachedDb) {
    return cachedDb;
  }
  const localDb = readLocalFileDb();
  cachedDb = localDb || defaultState();
  writeLocalFileDb(cachedDb);
  return cachedDb;
}

export function saveDb(db) {
  const normalized = normalizeDb(db);
  cachedDb = normalized;
  writeLocalFileDb(normalized);

  if (pgPool && cloudEnabled) {
    const snapshot = JSON.stringify(normalized);
    pgWriteQueue = pgWriteQueue
      .then(() =>
        pgPool.query(
          `INSERT INTO app_state (id, data, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
          ['main', snapshot]
        )
      )
      .catch((err) => {
        console.error('PostgreSQL saveDb error:', err?.message || err);
      });
  }
}

export async function flushCloudWrites() {
  await pgWriteQueue;
}
