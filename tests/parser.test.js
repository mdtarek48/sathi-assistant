import assert from 'node:assert/strict';
import { fallbackProcessMessage, normalizeDigits } from '../server/parser.js';

// Fixed reference: 2026-12-01 19:00:00+06:00 (13:00:00Z)
const now = new Date('2026-12-01T13:00:00.000Z');
const tz = 360; // Asia/Dhaka (+06:00)

// 1. Bengali digits normalization
assert.equal(normalizeDigits('১০টা ৩০ মিনিট'), '10টা 30 মিনিট');

// 2. "আজ রাত ১০টায় গুরুত্বপূর্ণ কাজ আছে মনে করিয়ে দিও"
{
  const res = fallbackProcessMessage('আজ রাত ১০টায় আমার একটা গুরুত্বপূর্ণ কাজ আছে, মনে করিয়ে দিও', { now, tzOffsetMinutes: tz });
  assert.equal(res.action, 'create_reminder');
  assert.equal(res.reminder.dueAtISO, '2026-12-01T16:00:00.000Z'); // 22:00 +06:00
  assert.match(res.reminder.title, /গুরুত্বপূর্ণ কাজ/);
}

// 3. "আমার ১০টায় একটা কাজ আছে মনে করিয়ে দিও" (no AM/PM at 7 PM -> should pick 10 PM today)
{
  const res = fallbackProcessMessage('আমার ১০টায় একটা কাজ আছে মনে করিয়ে দিও', { now, tzOffsetMinutes: tz });
  assert.equal(res.action, 'create_reminder');
  assert.equal(res.reminder.dueAtISO, '2026-12-01T16:00:00.000Z');
}

// 4. Relative minutes: "৩০ মিনিট পর ওষুধ খাব"
{
  const res = fallbackProcessMessage('৩০ মিনিট পর ওষুধ খাব', { now, tzOffsetMinutes: tz });
  assert.equal(res.action, 'create_reminder');
  assert.equal(res.reminder.dueAtISO, '2026-12-01T13:30:00.000Z');
}

// 5. Tomorrow morning: "কাল সকাল ৯টায় ডাক্তার দেখানো"
{
  const res = fallbackProcessMessage('কাল সকাল ৯টায় ডাক্তার দেখানো মনে করিয়ে দিও', { now, tzOffsetMinutes: tz });
  assert.equal(res.action, 'create_reminder');
  assert.equal(res.reminder.dueAtISO, '2026-12-02T03:00:00.000Z'); // 09:00 +06:00
}

// 6. List reminders intent
{
  const res = fallbackProcessMessage('আমার কী কী কাজ আছে?', {
    now,
    tzOffsetMinutes: tz,
    pendingReminders: [{ id: '1', title: 'গুরুত্বপূর্ণ কাজ', dueAt: '2026-12-01T16:00:00.000Z', status: 'pending' }]
  });
  assert.equal(res.action, 'list_reminders');
  assert.match(res.reply, /গুরুত্বপূর্ণ কাজ/);
}

// 7. Spoken Bengali hour word + digits: "আজ রাত আটটা 13 টার সময়"
{
  const res = fallbackProcessMessage('আচ্ছা তুমি আজ রাত আটটা 13 টার সময় একটা রিমাইন্ডার দিয়ে দাও', { now, tzOffsetMinutes: tz });
  assert.equal(res.action, 'create_reminder');
  assert.equal(res.reminder.dueAtISO, '2026-12-01T14:13:00.000Z'); // 20:13 +06:00
}

// 8. Spoken Bengali relative minutes: "পাঁচ মিনিট পর পানি খাব"
{
  const res = fallbackProcessMessage('পাঁচ মিনিট পর পানি খাব', { now, tzOffsetMinutes: tz });
  assert.equal(res.action, 'create_reminder');
  assert.equal(res.reminder.dueAtISO, '2026-12-01T13:05:00.000Z');
}

console.log('All parser tests passed!');
