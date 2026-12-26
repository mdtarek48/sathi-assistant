import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initStore, isCloudDbActive, loadDb, saveDb } from './store.js';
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

const initialDb = await initStore();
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
    cloudDb: isCloudDbActive(),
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

const VALID_NOTE_TYPES = new Set(['general', 'receivable', 'payable']);

function normalizeNoteName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ');
}

function ensureNoteLedger(note) {
  if (!note || note.type === 'general') return note;
  if (!Array.isArray(note.entries)) {
    const initialAmt = Math.max(0, Number(note.amount) || 0);
    note.initialType = note.type;
    note.entries = initialAmt > 0
      ? [
          {
            id: crypto.randomUUID(),
            op: 'add',
            amount: initialAmt,
            note: note.content || 'শুরুর হিসাব',
            at: note.createdAt || new Date().toISOString(),
            balanceAfter: initialAmt,
            typeAfter: note.type
          }
        ]
      : [];
  } else if (!note.initialType) {
    note.initialType = note.type;
  }
  return note;
}

function rebuildLedger(note) {
  if (!note || note.type === 'general') return note;
  ensureNoteLedger(note);
  let currentType = note.initialType || note.type;
  let balance = 0;

  for (const entry of note.entries) {
    const amt = Math.max(0, Number(entry.amount) || 0);
    if (entry.op === 'sub') {
      balance -= amt;
      if (balance < 0) {
        currentType = currentType === 'receivable' ? 'payable' : 'receivable';
        balance = Math.abs(balance);
      }
    } else {
      balance += amt;
    }
    entry.balanceAfter = balance;
    entry.typeAfter = currentType;
  }

  note.type = currentType;
  note.amount = balance;
  if (note.entries.length > 0) {
    note.settled = balance === 0;
  }
  return note;
}

function appendLedgerEntry(note, { op, amount, noteText = '' }) {
  ensureNoteLedger(note);
  const safeAmt = Math.max(0, Number(amount) || 0);
  if (safeAmt <= 0) return note;
  note.entries.push({
    id: crypto.randomUUID(),
    op: op === 'sub' ? 'sub' : 'add',
    amount: safeAmt,
    note: String(noteText || '').trim(),
    at: new Date().toISOString()
  });
  return rebuildLedger(note);
}

app.get('/api/notes', (_req, res) => {
  const db = loadDb();
  const list = (db.notes || []).map((n) => (n.type === 'general' ? n : ensureNoteLedger({ ...n })));
  const sorted = list.sort((a, b) => {
    if (Boolean(a.settled) !== Boolean(b.settled)) return a.settled ? 1 : -1;
    return new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt);
  });
  res.json({ notes: sorted });
});

app.post('/api/notes', (req, res) => {
  const { title, type = 'general', amount = 0, content = '' } = req.body || {};
  const cleanTitle = normalizeNoteName(title);
  if (!cleanTitle) {
    return res.status(400).json({ error: 'নোট বা হিসাবের নাম লিখুন।' });
  }
  const safeType = VALID_NOTE_TYPES.has(type) ? type : 'general';
  const parsedAmount = safeType === 'general' ? 0 : Math.max(0, Number(amount) || 0);

  const db = loadDb();
  db.notes = Array.isArray(db.notes) ? db.notes : [];
  const duplicate = db.notes.some((n) => normalizeNoteName(n.title).toLowerCase() === cleanTitle.toLowerCase());
  if (duplicate) {
    return res.status(409).json({ error: `"${cleanTitle}" নামে আগেই একটি নোট/হিসাব আছে। আলাদা নাম দিন অথবা নিচেরটি আপডেট করুন।` });
  }

  const nowIso = new Date().toISOString();
  const cleanContent = String(content || '').trim();
  const note = {
    id: crypto.randomUUID(),
    title: cleanTitle,
    type: safeType,
    amount: parsedAmount,
    content: cleanContent,
    settled: false,
    createdAt: nowIso,
    updatedAt: nowIso
  };
  if (safeType !== 'general') {
    note.initialType = safeType;
    note.entries = parsedAmount > 0
      ? [
          {
            id: crypto.randomUUID(),
            op: 'add',
            amount: parsedAmount,
            note: cleanContent || 'শুরুর হিসাব',
            at: nowIso,
            balanceAfter: parsedAmount,
            typeAfter: safeType
          }
        ]
      : [];
  }
  db.notes.push(note);
  saveDb(db);
  return res.status(201).json({ note });
});

app.post('/api/notes/:id/entries', (req, res) => {
  const { id } = req.params;
  const { op = 'add', amount, note: entryNote = '' } = req.body || {};
  const parsedAmount = Math.max(0, Number(amount) || 0);
  if (parsedAmount <= 0) {
    return res.status(400).json({ error: 'সঠিক টাকার পরিমাণ লিখুন।' });
  }

  const db = loadDb();
  db.notes = Array.isArray(db.notes) ? db.notes : [];
  const target = db.notes.find((n) => n.id === id);
  if (!target) {
    return res.status(404).json({ error: 'হিসাবটি পাওয়া যায়নি।' });
  }
  if (target.type === 'general') {
    return res.status(400).json({ error: 'সাধারণ নোটে টাকার লেনদেন যোগ করা যায় না।' });
  }

  appendLedgerEntry(target, { op, amount: parsedAmount, noteText: entryNote });
  target.updatedAt = new Date().toISOString();
  saveDb(db);
  return res.json({ note: target });
});

app.delete('/api/notes/:id/entries/:entryId', (req, res) => {
  const { id, entryId } = req.params;
  const db = loadDb();
  db.notes = Array.isArray(db.notes) ? db.notes : [];
  const target = db.notes.find((n) => n.id === id);
  if (!target || target.type === 'general') {
    return res.status(404).json({ error: 'হিসাবটি পাওয়া যায়নি।' });
  }
  ensureNoteLedger(target);
  const before = target.entries.length;
  target.entries = target.entries.filter((e) => e.id !== entryId);
  if (target.entries.length < before) {
    rebuildLedger(target);
    target.updatedAt = new Date().toISOString();
    saveDb(db);
  }
  return res.json({ note: target, deleted: target.entries.length < before });
});

app.patch('/api/notes/:id', (req, res) => {
  const { id } = req.params;
  const { title, type, amount, content, settled } = req.body || {};
  const db = loadDb();
  db.notes = Array.isArray(db.notes) ? db.notes : [];
  const target = db.notes.find((n) => n.id === id);
  if (!target) {
    return res.status(404).json({ error: 'নোটটি পাওয়া যায়নি।' });
  }

  if (typeof title === 'string') {
    const cleanTitle = normalizeNoteName(title);
    if (!cleanTitle) {
      return res.status(400).json({ error: 'নোটের নাম খালি রাখা যাবে না।' });
    }
    const duplicate = db.notes.some(
      (n) => n.id !== id && normalizeNoteName(n.title).toLowerCase() === cleanTitle.toLowerCase()
    );
    if (duplicate) {
      return res.status(409).json({ error: `"${cleanTitle}" নামে আগেই আরেকটি নোট আছে। আলাদা নাম দিন।` });
    }
    target.title = cleanTitle;
  }

  if (typeof type === 'string' && VALID_NOTE_TYPES.has(type)) {
    target.type = type;
  }
  if (target.type === 'general') {
    target.amount = 0;
  } else if (amount !== undefined) {
    const num = Math.max(0, Number(amount) || 0);
    ensureNoteLedger(target);
    const diff = num - (Number(target.amount) || 0);
    if (diff !== 0) {
      appendLedgerEntry(target, {
        op: diff > 0 ? 'add' : 'sub',
        amount: Math.abs(diff),
        noteText: 'ব্যালান্স এডিট'
      });
    }
  }
  if (typeof content === 'string') {
    target.content = content.trim();
  }
  if (typeof settled === 'boolean') {
    target.settled = settled;
  }
  target.updatedAt = new Date().toISOString();
  saveDb(db);
  return res.json({ note: target });
});

app.delete('/api/notes/:id', (req, res) => {
  const { id } = req.params;
  const db = loadDb();
  db.notes = Array.isArray(db.notes) ? db.notes : [];
  const before = db.notes.length;
  db.notes = db.notes.filter((n) => n.id !== id);
  saveDb(db);
  res.json({ deleted: db.notes.length < before });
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

app.post('/api/gemini-status', async (req, res) => {
  const { apiKey } = req.body || {};
  const db = loadDb();
  const effectiveKey = (typeof apiKey === 'string' && apiKey.trim())
    ? apiKey.trim()
    : (db.settings?.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();

  if (!effectiveKey) {
    return res.json({ active: false, reason: 'missing' });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const checkRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(effectiveKey)}`,
      { signal: controller.signal }
    );
    if (checkRes.ok) {
      return res.json({ active: true });
    }
    return res.json({ active: false, reason: 'invalid', status: checkRes.status });
  } catch {
    return res.json({ active: false, reason: 'network' });
  } finally {
    clearTimeout(timer);
  }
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

function findNoteByQuery(notes, query) {
  const raw = String(query || '').trim();
  if (!raw) return null;
  const q = normalizeNoteName(raw).toLowerCase();
  return (
    notes.find((n) => n.id === raw || normalizeNoteName(n.title).toLowerCase() === q) ||
    notes.find((n) => normalizeNoteName(n.title).toLowerCase().includes(q)) ||
    null
  );
}

app.post('/api/chat', async (req, res) => {
  try {
    const { text, history, apiKey, tzOffsetMinutes, withAudio, fromLive } = req.body || {};
    if (!text || !String(text).trim()) {
      return res.status(400).json({ error: 'Message text is required' });
    }

    const db = loadDb();
    db.notes = Array.isArray(db.notes) ? db.notes : [];
    const effectiveKey = (typeof apiKey === 'string' && apiKey.trim()) ? apiKey.trim() : db.settings?.geminiApiKey;
    const pending = db.reminders.filter((r) => r.status === 'pending');

    const result = await processAssistantMessage({
      text: String(text).trim(),
      history,
      apiKey: effectiveKey,
      tzOffsetMinutes: typeof tzOffsetMinutes === 'number' ? tzOffsetMinutes : 360,
      pendingReminders: pending,
      notes: db.notes,
      liveMode: Boolean(fromLive)
    });

    let createdReminder = null;
    let cancelledReminder = null;
    let createdNote = null;
    let updatedNote = null;
    let deletedNote = null;
    let replyText = result.reply;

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
    } else if (result.action === 'create_note' && result.note?.title) {
      const cleanTitle = normalizeNoteName(result.note.title);
      if (cleanTitle) {
        const duplicate = db.notes.some(
          (n) => normalizeNoteName(n.title).toLowerCase() === cleanTitle.toLowerCase()
        );
        if (duplicate) {
          replyText = `${replyText}\n\n⚠️ "${cleanTitle}" নামে আগেই একটি নোট রয়েছে, তাই আলাদা নামে নতুন নোট করতে বলুন অথবা আগের নোটটি আপডেট করতে বলুন।`;
        } else {
          const safeType = VALID_NOTE_TYPES.has(result.note.type) ? result.note.type : 'general';
          const parsedAmount = safeType === 'general' ? 0 : Math.max(0, Number(result.note.amount) || 0);
          const nowIso = new Date().toISOString();
          const cleanContent = String(result.note.content || '').trim();
          createdNote = {
            id: crypto.randomUUID(),
            title: cleanTitle,
            type: safeType,
            amount: parsedAmount,
            content: cleanContent,
            settled: false,
            createdAt: nowIso,
            updatedAt: nowIso
          };
          if (safeType !== 'general') {
            createdNote.initialType = safeType;
            createdNote.entries = parsedAmount > 0
              ? [
                  {
                    id: crypto.randomUUID(),
                    op: 'add',
                    amount: parsedAmount,
                    note: cleanContent || 'শুরুর হিসাব',
                    at: nowIso,
                    balanceAfter: parsedAmount,
                    typeAfter: safeType
                  }
                ]
              : [];
          }
          db.notes.push(createdNote);
          saveDb(db);
        }
      }
    } else if (result.action === 'update_note') {
      const query = result.noteQuery || result.note?.id || result.note?.title;
      const target = findNoteByQuery(db.notes, query);
      if (target && result.note) {
        const nextTitle = result.note.title ? normalizeNoteName(result.note.title) : '';
        if (nextTitle && nextTitle.toLowerCase() !== normalizeNoteName(target.title).toLowerCase()) {
          const conflict = db.notes.some(
            (n) => n.id !== target.id && normalizeNoteName(n.title).toLowerCase() === nextTitle.toLowerCase()
          );
          if (!conflict) {
            target.title = nextTitle;
          }
        }
        if (result.note.type && VALID_NOTE_TYPES.has(result.note.type)) {
          target.type = result.note.type;
        }
        if (target.type === 'general') {
          target.amount = 0;
          if (typeof result.note.appendContent === 'string' && result.note.appendContent.trim()) {
            const extra = result.note.appendContent.trim();
            target.content = target.content ? `${target.content}\n${extra}` : extra;
          } else if (typeof result.note.content === 'string' && result.note.content.trim()) {
            target.content = result.note.content.trim();
          }
        } else {
          ensureNoteLedger(target);
          const entryNoteText = String(result.note.entryNote || result.note.appendContent || '').trim();
          if (typeof result.note.deltaAmount === 'number' && result.note.deltaAmount !== 0) {
            appendLedgerEntry(target, {
              op: result.note.deltaAmount > 0 ? 'add' : 'sub',
              amount: Math.abs(result.note.deltaAmount),
              noteText: entryNoteText || (result.note.deltaAmount > 0 ? 'যোগ' : 'বিয়োগ')
            });
          } else if (result.note.amount !== undefined && result.note.amount !== null) {
            const nextAmt = Math.max(0, Number(result.note.amount) || 0);
            const diff = nextAmt - (Number(target.amount) || 0);
            if (diff !== 0) {
              appendLedgerEntry(target, {
                op: diff > 0 ? 'add' : 'sub',
                amount: Math.abs(diff),
                noteText: entryNoteText || 'হিসাব আপডেট'
              });
            }
          } else if (result.note.settled === true && Number(target.amount) > 0) {
            appendLedgerEntry(target, {
              op: 'sub',
              amount: Number(target.amount),
              noteText: entryNoteText || 'পরিশোধিত'
            });
          }
          if (typeof result.note.content === 'string' && result.note.content.trim()) {
            target.content = result.note.content.trim();
          }
        }
        if (typeof result.note.settled === 'boolean') {
          target.settled = result.note.settled;
        }
        target.updatedAt = new Date().toISOString();
        updatedNote = target;
        saveDb(db);
      } else {
        replyText = `${replyText}\n\n⚠️ এই নামে কোনো নোট খুঁজে পাওয়া যায়নি।`;
      }
    } else if (result.action === 'delete_note' && result.noteQuery) {
      const target = findNoteByQuery(db.notes, result.noteQuery);
      if (target) {
        const idx = db.notes.findIndex((n) => n.id === target.id);
        if (idx !== -1) {
          [deletedNote] = db.notes.splice(idx, 1);
          saveDb(db);
        }
      } else {
        replyText = `${replyText}\n\n⚠️ মুছে ফেলার মতো নোটটি খুঁজে পাওয়া যায়নি।`;
      }
    }

    let audioBase64 = null;
    let audioMimeType = null;
    // Return inline TTS only for live voice calls so normal chat text appears immediately
    const shouldInlineAudio = withAudio && fromLive && replyText && effectiveKey;
    if (shouldInlineAudio) {
      const audio = await synthesizeFemaleVoice({
        text: replyText,
        apiKey: effectiveKey,
        voiceName: 'Leda'
      });
      if (audio) {
        audioBase64 = audio.buffer.toString('base64');
        audioMimeType = audio.mimeType;
      }
    }

    return res.json({
      reply: replyText,
      action: result.action,
      provider: result.provider,
      webSearched: Boolean(result.webSearched),
      sources: result.sources || [],
      aiError: result.aiError || null,
      needsApiKeyHint: Boolean(result.needsApiKeyHint),
      createdReminder,
      cancelledReminder,
      createdNote,
      updatedNote,
      deletedNote,
      audioBase64,
      audioMimeType
    });
  } catch (err) {
    console.error('Error in /api/chat:', err);
    return res.status(500).json({
      reply: 'দুঃখিত, সার্ভারে একটি সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
      action: 'chat',
      provider: 'local-fallback',
      aiError: err?.message || 'Internal server error'
    });
  }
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

process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`My Assistant server running at http://localhost:${PORT}`);
});
