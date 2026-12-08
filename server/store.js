import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import webpush from 'web-push';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');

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
      telegramChatId: process.env.TELEGRAM_CHAT_ID || ''
    }
  };
}

export function loadDb() {
  ensureDataDir();
  if (!fs.existsSync(DB_PATH)) {
    const initial = defaultState();
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed.vapidKeys?.publicKey || !parsed.vapidKeys?.privateKey) {
      parsed.vapidKeys = webpush.generateVAPIDKeys();
    }
    parsed.reminders = Array.isArray(parsed.reminders) ? parsed.reminders : [];
    parsed.notes = Array.isArray(parsed.notes) ? parsed.notes : [];
    parsed.subscriptions = Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [];
    const saved = parsed.settings || {};
    parsed.settings = {
      geminiApiKey: saved.geminiApiKey || process.env.GEMINI_API_KEY || '',
      ntfyTopic: saved.ntfyTopic || process.env.NTFY_TOPIC || '',
      telegramBotToken: saved.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '',
      telegramChatId: saved.telegramChatId || process.env.TELEGRAM_CHAT_ID || '',
      voiceName: 'Leda'
    };
    return parsed;
  } catch {
    const fallback = defaultState();
    fs.writeFileSync(DB_PATH, JSON.stringify(fallback, null, 2), 'utf8');
    return fallback;
  }
}

export function saveDb(db) {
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
