import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDb, saveDb } from './store.js';
import { processAssistantMessage, synthesizeFemaleVoice } from './ai.js';
import {
  addSseClient,
  configureWebPush,
  deliverReminderOnline,
  startReminderScheduler
} from './notifier.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(PUBLIC_DIR, { dotfiles: 'allow' }));

app.get('/.well-known/assetlinks.json', (_req, res) => {
  if (process.env.ASSETLINKS_JSON) {
    res.setHeader('Content-Type', 'application/json');
    return res.send(process.env.ASSETLINKS_JSON);
  }
  if (process.env.ANDROID_PACKAGE_NAME && process.env.ANDROID_SHA256) {
    return res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: process.env.ANDROID_PACKAGE_NAME.trim(),
          sha256_cert_fingerprints: [process.env.ANDROID_SHA256.trim()]
        }
      }
    ]);
  }
  const filePath = path.join(PUBLIC_DIR, '.well-known', 'assetlinks.json');
  if (fs.existsSync(filePath)) {
    return res.sendFile(filePath);
  }
  return res.status(404).json([]);
});

const initialDb = loadDb();
configureWebPush(initialDb.vapidKeys);
startReminderScheduler();

app.get('/api/ping', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ok: true, ts: Date.now() });
});

app.get('/api/health', (_req, res) => {
  const db = loadDb();
  res.json({
    ok: true,
    pendingReminders: db.reminders.filter((r) => r.status === 'pending').length,
    pushSubscriptions: db.subscriptions.length,
    hasGeminiKey: Boolean(db.settings?.geminiApiKey),
    hasNtfy: Boolean(db.settings?.ntfyTopic),
    hasTelegram: Boolean(db.settings?.telegramBotToken && db.settings?.telegramChatId)
  });
});

app.get('/api/vapid-public-key', (_req, res) => {
  const db = loadDb();
  res.json({ publicKey: db.vapidKeys.publicKey });
});

app.post('/api/subscribe', (req, res) => {
  const subscription = req.body;
  if (!subscription?.endpoint) {
    return res.status(400).json({ error: 'Invalid push subscription' });
  }
  const db = loadDb();
  const exists = db.subscriptions.some((s) => s.endpoint === subscription.endpoint);
  if (!exists) {
    db.subscriptions.push(subscription);
    saveDb(db);
  }
  return res.json({ ok: true, count: db.subscriptions.length });
});

app.post('/api/unsubscribe', (req, res) => {
  const { endpoint } = req.body || {};
  const db = loadDb();
  db.subscriptions = db.subscriptions.filter((s) => s.endpoint !== endpoint);
  saveDb(db);
  res.json({ ok: true });
});

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  addSseClient(res);
});

app.get('/api/reminders', (_req, res) => {
  const db = loadDb();
  const sorted = [...db.reminders].sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt));
  res.json({ reminders: sorted });
});

app.post('/api/reminders', (req, res) => {
  const { title, dueAt } = req.body || {};
  if (!title || !dueAt || Number.isNaN(new Date(dueAt).getTime())) {
    return res.status(400).json({ error: 'Valid title and dueAt ISO time are required' });
  }
  const db = loadDb();
  const reminder = {
    id: crypto.randomUUID(),
    title: String(title).trim(),
    dueAt: new Date(dueAt).toISOString(),
    status: 'pending',
    createdAt: new Date().toISOString()
  };
  db.reminders.push(reminder);
  saveDb(db);
  return res.status(201).json({ reminder });
});

app.patch('/api/reminders/:id', (req, res) => {
  const { id } = req.params;
  const { status, dueAt } = req.body || {};
  const db = loadDb();
  const target = db.reminders.find((r) => r.id === id);
  if (!target) {
    return res.status(404).json({ error: 'Reminder not found' });
  }
  if (status) target.status = status;
  if (dueAt && !Number.isNaN(new Date(dueAt).getTime())) {
    target.dueAt = new Date(dueAt).toISOString();
    target.status = 'pending';
  }
  saveDb(db);
  return res.json({ reminder: target });
});

app.delete('/api/reminders/:id', (req, res) => {
  const { id } = req.params;
  const db = loadDb();
  const before = db.reminders.length;
  db.reminders = db.reminders.filter((r) => r.id !== id);
  saveDb(db);
  res.json({ deleted: db.reminders.length < before });
});

app.get('/api/settings', (_req, res) => {
  const db = loadDb();
  res.json({
    hasGeminiKey: Boolean(db.settings?.geminiApiKey),
    ntfyTopic: db.settings?.ntfyTopic || '',
    hasTelegram: Boolean(db.settings?.telegramBotToken && db.settings?.telegramChatId),
    telegramChatId: db.settings?.telegramChatId || '',
    voiceName: db.settings?.voiceName || 'Aoede'
  });
});

app.post('/api/settings', (req, res) => {
  const { geminiApiKey, ntfyTopic, telegramBotToken, telegramChatId, voiceName } = req.body || {};
  const db = loadDb();
  if (typeof geminiApiKey === 'string') db.settings.geminiApiKey = geminiApiKey.trim();
  if (typeof ntfyTopic === 'string') db.settings.ntfyTopic = ntfyTopic.trim();
  if (typeof telegramBotToken === 'string') db.settings.telegramBotToken = telegramBotToken.trim();
  if (typeof telegramChatId === 'string') db.settings.telegramChatId = telegramChatId.trim();
  if (typeof voiceName === 'string' && voiceName.trim()) db.settings.voiceName = voiceName.trim();
  saveDb(db);
  res.json({
    ok: true,
    hasGeminiKey: Boolean(db.settings.geminiApiKey),
    ntfyTopic: db.settings.ntfyTopic,
    hasTelegram: Boolean(db.settings.telegramBotToken && db.settings.telegramChatId),
    voiceName: db.settings.voiceName || 'Aoede'
  });
});

app.post('/api/tts', async (req, res) => {
  const { text, apiKey, voiceName } = req.body || {};
  if (!text || !String(text).trim()) {
    return res.status(400).json({ error: 'Text is required' });
  }
  const db = loadDb();
  const effectiveKey = (typeof apiKey === 'string' && apiKey.trim()) ? apiKey.trim() : db.settings?.geminiApiKey;
  const effectiveVoice = (typeof voiceName === 'string' && voiceName.trim()) ? voiceName.trim() : (db.settings?.voiceName || 'Aoede');

  const audio = await synthesizeFemaleVoice({
    text: String(text),
    apiKey: effectiveKey,
    voiceName: effectiveVoice
  });

  if (!audio) {
    return res.status(503).json({ error: 'Neural TTS unavailable' });
  }

  res.setHeader('Content-Type', audio.mimeType);
  res.setHeader('Cache-Control', 'no-store');
  return res.send(audio.buffer);
});

app.post('/api/chat', async (req, res) => {
  const { text, history, apiKey, tzOffsetMinutes, withAudio, fromLive } = req.body || {};
  if (!text || !String(text).trim()) {
    return res.status(400).json({ error: 'Message text is required' });
  }

  const db = loadDb();
  const effectiveKey = (typeof apiKey === 'string' && apiKey.trim()) ? apiKey.trim() : db.settings?.geminiApiKey;
  const pending = db.reminders.filter((r) => r.status === 'pending');

  const result = await processAssistantMessage({
    text: String(text).trim(),
    history,
    apiKey: effectiveKey,
    tzOffsetMinutes: typeof tzOffsetMinutes === 'number' ? tzOffsetMinutes : 360,
    pendingReminders: pending,
    liveMode: Boolean(fromLive)
  });

  let createdReminder = null;
  let cancelledReminder = null;

  if (result.action === 'create_reminder' && result.reminder?.dueAtISO) {
    const parsedDue = new Date(result.reminder.dueAtISO);
    if (!Number.isNaN(parsedDue.getTime())) {
      createdReminder = {
        id: crypto.randomUUID(),
        title: String(result.reminder.title || 'গুরুত্বপূর্ণ কাজ').trim(),
        dueAt: parsedDue.toISOString(),
        status: 'pending',
        createdAt: new Date().toISOString()
      };
      db.reminders.push(createdReminder);
      saveDb(db);
    }
  } else if (result.action === 'cancel_reminder' && result.cancelQuery) {
    const q = String(result.cancelQuery).toLowerCase();
    const idx = db.reminders.findIndex((r) => r.status === 'pending' && r.title.toLowerCase().includes(q));
    if (idx !== -1) {
      [cancelledReminder] = db.reminders.splice(idx, 1);
      saveDb(db);
    }
  }

  let audioBase64 = null;
  let audioMimeType = null;
  // Return inline TTS only for live voice calls so normal chat text appears immediately
  const shouldInlineAudio = withAudio && fromLive && result.reply && effectiveKey;
  if (shouldInlineAudio) {
    const audio = await synthesizeFemaleVoice({
      text: result.reply,
      apiKey: effectiveKey,
      voiceName: 'Leda'
    });
    if (audio) {
      audioBase64 = audio.buffer.toString('base64');
      audioMimeType = audio.mimeType;
    }
  }

  return res.json({
    reply: result.reply,
    action: result.action,
    provider: result.provider,
    webSearched: Boolean(result.webSearched),
    sources: result.sources || [],
    aiError: result.aiError || null,
    needsApiKeyHint: Boolean(result.needsApiKeyHint),
    createdReminder,
    cancelledReminder,
    audioBase64,
    audioMimeType
  });
});

app.post('/api/test-notification', async (_req, res) => {
  const db = loadDb();
  const testReminder = {
    id: 'test-' + Date.now(),
    title: 'এটি একটি টেস্ট রিমাইন্ডার!',
    dueAt: new Date().toISOString()
  };
  const delivery = await deliverReminderOnline(testReminder, db);
  saveDb(db);
  res.json({ ok: true, delivery });
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Shathi Assistant server running at http://localhost:${PORT}`);
});
