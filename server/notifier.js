import webpush from 'web-push';
import { loadDb, saveDb } from './store.js';

const sseClients = new Set();

export function addSseClient(res) {
  sseClients.add(res);
  res.on('close', () => sseClients.delete(res));
}

export function broadcastSse(eventName, data) {
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

export function configureWebPush(vapidKeys) {
  const subject = process.env.VAPID_SUBJECT || 'mailto:assistant@example.com';
  webpush.setVapidDetails(subject, vapidKeys.publicKey, vapidKeys.privateKey);
}

export async function deliverReminderOnline(reminder, db) {
  const results = { webPush: 0, webPushFailed: 0, ntfy: false, telegram: false, sse: sseClients.size };
  const title = 'তোমার একটা কাজ আছে! — সাথী';
  const body = reminder.title;

  // 1. Live in-app SSE alert (alarm sound + TTS speech)
  broadcastSse('reminder-due', {
    id: reminder.id,
    title: reminder.title,
    dueAt: reminder.dueAt,
    body
  });

  // 2. Web Push (works on Android Chrome / PWA even when app is closed, while online)
  if (db.subscriptions.length > 0) {
    configureWebPush(db.vapidKeys);
    const activeSubs = [];
    for (const sub of db.subscriptions) {
      try {
        await webpush.sendNotification(
          sub,
          JSON.stringify({
            title,
            body,
            id: reminder.id,
            dueAt: reminder.dueAt,
            url: '/'
          })
        );
        results.webPush += 1;
        activeSubs.push(sub);
      } catch (err) {
        results.webPushFailed += 1;
        // Keep subscription unless it is permanently gone/expired
        if (err.statusCode !== 404 && err.statusCode !== 410) {
          activeSubs.push(sub);
        }
      }
    }
    if (activeSubs.length !== db.subscriptions.length) {
      db.subscriptions = activeSubs;
    }
  }

  // 3. Optional ntfy.sh online mobile push channel
  const ntfyTopic = db.settings?.ntfyTopic?.trim();
  if (ntfyTopic) {
    try {
      const res = await fetch(`https://ntfy.sh/${encodeURIComponent(ntfyTopic)}`, {
        method: 'POST',
        headers: {
          Title: 'Reminder - My Assistant',
          Priority: 'urgent',
          Tags: 'alarm_clock,bell'
        },
        body
      });
      results.ntfy = res.ok;
    } catch {
      results.ntfy = false;
    }
  }

  // 4. Optional Telegram Bot online notification
  const botToken = db.settings?.telegramBotToken?.trim();
  const chatId = db.settings?.telegramChatId?.trim();
  if (botToken && chatId) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: `⏰ *রিমাইন্ডার*\n${reminder.title}`,
          parse_mode: 'Markdown'
        })
      });
      results.telegram = res.ok;
    } catch {
      results.telegram = false;
    }
  }

  return results;
}

export function startReminderScheduler() {
  const tick = async () => {
    try {
      const db = loadDb();
      const nowMs = Date.now();
      let changed = false;

      for (const reminder of db.reminders) {
        if (reminder.status === 'pending' && new Date(reminder.dueAt).getTime() <= nowMs) {
          reminder.status = 'sent';
          reminder.sentAt = new Date(nowMs).toISOString();
          changed = true;
          try {
            reminder.delivery = await deliverReminderOnline(reminder, db);
          } catch (err) {
            reminder.deliveryError = err.message;
          }
        }
      }

      if (changed) {
        saveDb(db);
      }
    } catch (err) {
      console.error('Reminder scheduler error:', err?.message || err);
    }
  };

  const timer = setInterval(tick, 2000);
  timer.unref();
  return timer;
}
