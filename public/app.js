const messagesEl = document.getElementById('messages');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const micBtn = document.getElementById('micBtn');
const reminderCountEl = document.getElementById('reminderCount');
const remindersListEl = document.getElementById('remindersList');
const noteCountEl = document.getElementById('noteCount');
const generalNoteCountEl = document.getElementById('generalNoteCount');
const accountNoteCountEl = document.getElementById('accountNoteCount');

const generalNotesView = document.getElementById('generalNotesView');
const openNewGeneralBtn = document.getElementById('openNewGeneralBtn');
const generalNoteForm = document.getElementById('generalNoteForm');
const generalFormHeading = document.getElementById('generalFormHeading');
const generalNoteTitle = document.getElementById('generalNoteTitle');
const generalNoteContent = document.getElementById('generalNoteContent');
const generalNoteError = document.getElementById('generalNoteError');
const cancelGeneralBtn = document.getElementById('cancelGeneralBtn');
const saveGeneralBtn = document.getElementById('saveGeneralBtn');
const generalNotesList = document.getElementById('generalNotesList');

const accountsView = document.getElementById('accountsView');
const accountsListView = document.getElementById('accountsListView');
const openNewAccountBtn = document.getElementById('openNewAccountBtn');
const accountCreateForm = document.getElementById('accountCreateForm');
const accountFormHeading = document.getElementById('accountFormHeading');
const accountTitleInput = document.getElementById('accountTitle');
const accountTypeSelect = document.getElementById('accountType');
const accountAmountInput = document.getElementById('accountAmount');
const accountContentInput = document.getElementById('accountContent');
const accountFormError = document.getElementById('accountFormError');
const cancelAccountBtn = document.getElementById('cancelAccountBtn');
const saveAccountBtn = document.getElementById('saveAccountBtn');
const accountsList = document.getElementById('accountsList');

const accountDetailView = document.getElementById('accountDetailView');
const backToAccountsBtn = document.getElementById('backToAccountsBtn');
const editOpenAccountBtn = document.getElementById('editOpenAccountBtn');
const deleteOpenAccountBtn = document.getElementById('deleteOpenAccountBtn');
const accountBalanceCard = document.getElementById('accountBalanceCard');
const ledgerTxAmount = document.getElementById('ledgerTxAmount');
const ledgerTxNote = document.getElementById('ledgerTxNote');
const ledgerSubBtn = document.getElementById('ledgerSubBtn');
const ledgerAddBtn = document.getElementById('ledgerAddBtn');
const accountEntriesList = document.getElementById('accountEntriesList');
const pushBtn = document.getElementById('pushBtn');
const installBtn = document.getElementById('installBtn');
const statusBadge = document.getElementById('statusBadge');

const liveCallBtn = document.getElementById('liveCallBtn');
const liveModal = document.getElementById('liveModal');
const liveOrb = document.getElementById('liveOrb');
const liveStatusText = document.getElementById('liveStatusText');
const liveSubtitle = document.getElementById('liveSubtitle');
const interruptLiveBtn = document.getElementById('interruptLiveBtn');
const endLiveBtn = document.getElementById('endLiveBtn');

const settingsModal = document.getElementById('settingsModal');
const settingsForm = document.getElementById('settingsForm');
const geminiKeyInput = document.getElementById('geminiKeyInput');
const geminiStatusBadge = document.getElementById('geminiStatusBadge');
const voiceLangSelect = document.getElementById('voiceLangSelect');
const voiceNameSelect = document.getElementById('voiceNameSelect');
const fontFamilySelect = document.getElementById('fontFamilySelect');
const autoSpeakCheck = document.getElementById('autoSpeakCheck');
const ntfyInput = document.getElementById('ntfyInput');
const tgTokenInput = document.getElementById('tgTokenInput');
const tgChatInput = document.getElementById('tgChatInput');

const alarmModal = document.getElementById('alarmModal');
const alarmText = document.getElementById('alarmText');
const confirmModal = document.getElementById('confirmModal');
const confirmTitleEl = document.getElementById('confirmTitle');
const confirmMessageEl = document.getElementById('confirmMessage');
const confirmCancelBtn = document.getElementById('confirmCancelBtn');
const confirmOkBtn = document.getElementById('confirmOkBtn');
let activeAlarmReminder = null;
let deferredInstallPrompt = null;
let localTimers = new Map();
const firedAlarmIds = new Set();
let sharedAudioCtx = null;
let currentAudio = null;
let currentAudioUrl = null;
let speechResolve = null;
let activeSpeakBtn = null;

const DEFAULT_FONT = "'Noto Serif Bengali', 'Noto Serif', serif";

const state = {
  history: JSON.parse(localStorage.getItem('sathi_history') || '[]'),
  geminiApiKey: localStorage.getItem('sathi_gemini_key') || '',
  voiceLang: localStorage.getItem('sathi_voice_lang') || 'bn-BD',
  voiceName: 'Leda',
  fontFamily: localStorage.getItem('sathi_font_family') || DEFAULT_FONT,
  autoSpeak: localStorage.getItem('sathi_auto_speak_v2') === 'true',
  reminders: JSON.parse(localStorage.getItem('sathi_reminders_cache') || '[]'),
  notes: JSON.parse(localStorage.getItem('sathi_notes_cache') || '[]'),
  noteMode: 'general',
  selectedAccountId: null,
  editingGeneralId: null,
  editingAccountId: null,
  liveCallActive: false,
  liveBusy: false,
  isListening: false
};

function applyFontFamily(font) {
  document.documentElement.style.setProperty('--font-family', font || DEFAULT_FONT);
}
applyFontFamily(state.fontFamily);

function saveRemindersCache() {
  localStorage.setItem('sathi_reminders_cache', JSON.stringify(state.reminders));
}

function saveNotesCache() {
  localStorage.setItem('sathi_notes_cache', JSON.stringify(state.notes));
}

function saveHistory() {
  localStorage.setItem('sathi_history', JSON.stringify(state.history.slice(-30)));
}

function stopCurrentSpeech() {
  if (activeSpeakBtn) {
    activeSpeakBtn.textContent = '🔊 শুনুন';
    activeSpeakBtn = null;
  }
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio = null;
  }
  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = null;
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  if (speechResolve) {
    const r = speechResolve;
    speechResolve = null;
    r();
  }
}

function fallbackBrowserSpeak(text) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window) || !text) {
      resolve();
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = state.voiceLang;
    const voices = window.speechSynthesis.getVoices();
    const preferredFemale = voices.find((v) =>
      /bn/i.test(v.lang) && /tanishaa|nabanita|female|woman|girl|google বাংলা/i.test(v.name)
    ) || voices.find((v) => /bn/i.test(v.lang));
    if (preferredFemale) utter.voice = preferredFemale;
    utter.pitch = 1.15;
    utter.rate = 0.98;
    utter.onend = () => resolve();
    utter.onerror = () => resolve();
    speechResolve = resolve;
    window.speechSynthesis.speak(utter);
  });
}

async function playAudioBlob(blob, btnEl = null) {
  stopCurrentSpeech();
  activeSpeakBtn = btnEl;
  currentAudioUrl = URL.createObjectURL(blob);
  currentAudio = new Audio(currentAudioUrl);
  if (btnEl) btnEl.textContent = '⏹ থামান';

  await new Promise((resolve) => {
    speechResolve = resolve;
    currentAudio.onended = () => {
      stopCurrentSpeech();
    };
    currentAudio.onerror = () => {
      stopCurrentSpeech();
    };
    currentAudio.play().catch(() => {
      stopCurrentSpeech();
    });
  });
}

function base64ToBlob(base64, mimeType = 'audio/wav') {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

async function speakText(text, btnEl = null) {
  if (!text) return false;
  stopCurrentSpeech();
  activeSpeakBtn = btnEl;
  if (btnEl) btnEl.textContent = '⏳ কণ্ঠ তৈরি হচ্ছে...';

  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        apiKey: state.geminiApiKey,
        voiceName: 'Leda'
      })
    });
    if (!res.ok) throw new Error('TTS unavailable');

    const blob = await res.blob();
    if (btnEl && activeSpeakBtn !== btnEl) return null;
    await playAudioBlob(blob, btnEl);
    return true;
  } catch {
    const wasCancelled = btnEl && activeSpeakBtn !== btnEl;
    if (activeSpeakBtn === btnEl) activeSpeakBtn = null;
    if (btnEl) btnEl.textContent = '🔊 শুনুন';
    return wasCancelled ? null : false;
  }
}

function unlockAudioContext() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

document.addEventListener('pointerdown', unlockAudioContext, { passive: true });
document.addEventListener('keydown', unlockAudioContext, { passive: true });

function playAlarmChime() {
  try {
    const ctx = unlockAudioContext();
    if (!ctx) return;
    [0, 0.25, 0.5].forEach((delay, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = idx % 2 === 0 ? 880 : 1046.5;
      gain.gain.setValueAtTime(0.3, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.24);
    });
  } catch {
    // Audio playback may require prior user gesture
  }
}

async function showMobileNotification(title, body, tag) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const options = {
    body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    vibrate: [400, 150, 400, 150, 400],
    requireInteraction: true,
    tag: tag || 'sathi-reminder'
  };
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg?.showNotification) {
        await reg.showNotification(title, options);
        return;
      }
    }
    new Notification(title, options);
  } catch {
    // Notification blocked or unsupported
  }
}

async function triggerAlarmAlert(reminder) {
  if (!reminder?.id || firedAlarmIds.has(reminder.id)) return;
  firedAlarmIds.add(reminder.id);
  activeAlarmReminder = reminder;
  const isOnline = navigator.onLine;
  alarmText.textContent = isOnline
    ? reminder.title
    : `তোমার একটা কাজ আছে:\n${reminder.title}`;
  alarmModal.classList.remove('hidden');
  playAlarmChime();

  // Always show task name prominently on mobile/desktop screen
  showMobileNotification(
    'তোমার একটা কাজ আছে! — My Assistant',
    reminder.title,
    reminder.id
  );

  if (isOnline) {
    const played = await speakText(`সময় হয়েছে! তোমার নির্ধারিত কাজ: ${reminder.title}`);
    if (played) return;
  }

  // Offline voice announcement
  await fallbackBrowserSpeak(`তোমার একটা কাজ আছে: ${reminder.title}`);
}

function formatRichText(text) {
  const escaped = String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .replace(/^###\s+(.+)$/gm, '<strong>$1</strong>')
    .replace(/^##\s+(.+)$/gm, '<strong>$1</strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/^\*\s+/gm, '• ');
}

function setStatusBadge(text, stateClass = '') {
  statusBadge.textContent = text;
  statusBadge.className = stateClass ? `status-badge ${stateClass}` : 'status-badge';
}

function appendMessage(role, text, meta = '', sources = []) {
  const wrap = document.createElement('div');
  wrap.className = `msg ${role}`;
  if (role === 'assistant') {
    const bodyEl = document.createElement('div');
    bodyEl.innerHTML = formatRichText(text);
    wrap.appendChild(bodyEl);

    if (Array.isArray(sources) && sources.length > 0) {
      const srcWrap = document.createElement('div');
      srcWrap.className = 'msg-sources';
      for (const s of sources.slice(0, 3)) {
        if (!s?.url) continue;
        const a = document.createElement('a');
        a.className = 'source-link';
        a.href = s.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = `🔗 ${s.source || s.title || 'সূত্র'}`;
        a.title = s.title || s.url;
        srcWrap.appendChild(a);
      }
      if (srcWrap.children.length > 0) {
        wrap.appendChild(srcWrap);
      }
    }
  } else {
    wrap.textContent = text;
  }
  let speakBtn = null;

  if (role === 'assistant') {
    const metaRow = document.createElement('div');
    metaRow.className = 'msg-meta';
    const label = document.createElement('span');
    label.textContent = meta || 'সাথী';
    speakBtn = document.createElement('button');
    speakBtn.type = 'button';
    speakBtn.className = 'speak-btn';
    speakBtn.textContent = '🔊 শুনুন';
    speakBtn.onclick = async () => {
      if (activeSpeakBtn === speakBtn) {
        stopCurrentSpeech();
        return;
      }
      const played = await speakText(text, speakBtn);
      if (played === false) {
        activeSpeakBtn = speakBtn;
        speakBtn.textContent = '⏹ থামান';
        await fallbackBrowserSpeak(text);
        if (activeSpeakBtn === speakBtn) {
          activeSpeakBtn = null;
          speakBtn.textContent = '🔊 শুনুন';
        }
      }
    };
    metaRow.append(label, speakBtn);
    wrap.appendChild(metaRow);
  }

  messagesEl.appendChild(wrap);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return { wrap, speakBtn };
}

function appendTypingIndicator() {
  const wrap = document.createElement('div');
  wrap.className = 'msg assistant';
  wrap.style.opacity = '0.75';
  wrap.textContent = 'সাথী ভাবছে...';
  messagesEl.appendChild(wrap);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return wrap;
}

function renderInitialMessages() {
  messagesEl.innerHTML = '';
  if (state.history.length === 0) {
    appendMessage(
      'assistant',
      'আসসালামু আলাইকুম! আমি সাথী — আপনার বাংলাভাষী পার্সোনাল অ্যাসিস্ট্যান্ট।\nউপরে "📞 লাইভ কথা" চাপলে সরাসরি আমার সাথে কথা বলতে পারবেন, অথবা নিচে প্রশ্ন লিখতে পারেন!'
    );
    return;
  }
  for (const m of state.history) {
    appendMessage(m.role, m.text);
  }
}

function syncRemindersToSw() {
  if (!('serviceWorker' in navigator)) return;
  const payload = { type: 'SYNC_REMINDERS', reminders: state.reminders };
  if (navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage(payload);
  }
  navigator.serviceWorker.ready.then((reg) => {
    reg.active?.postMessage(payload);
  }).catch(() => {});
}

function getOfflineQueue(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]');
  } catch {
    return [];
  }
}

function setOfflineQueue(key, arr) {
  localStorage.setItem(key, JSON.stringify(arr));
}

function parseOfflineReminderOrChat(text) {
  const bnMap = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
  let norm = String(text || '').replace(/[০-৯]/g, (d) => bnMap[d] ?? d).trim();
  const bnWords = [
    ['পঞ্চাশ', '50'], ['পঁয়তাল্লিশ', '45'], ['চল্লিশ', '40'], ['পঁয়ত্রিশ', '35'],
    ['ত্রিশ', '30'], ['পঁচিশ', '25'], ['বিশ', '20'], ['পনেরো', '15'], ['পনের', '15'],
    ['চৌদ্দ', '14'], ['তেরো', '13'], ['বারো', '12'], ['এগারো', '11'], ['দশ', '10'],
    ['নয়', '9'], ['নয়', '9'], ['আট', '8'], ['সাত', '7'], ['ছয়', '6'], ['ছয়', '6'],
    ['পাঁচ', '5'], ['চার', '4'], ['তিন', '3'], ['দুই', '2'], ['এক', '1']
  ];
  for (const [w, n] of bnWords) {
    norm = norm.replace(new RegExp(`(^|\\s)${w}(?=\\s*(?:টা|টার|টায়|টায়|বাজে|মিনিট|ঘ[ণ্টন]্টা))`, 'g'), `$1${n}`);
    norm = norm.replace(new RegExp(`(টা\\s*)${w}(?=\\s*(?:মিনিট|টা|টার|টায়|টায়|$))`, 'g'), `$1${n}`);
  }
  const lower = norm.toLowerCase();
  const now = new Date();

  if (/কি\s*কি\s*কাজ|কী\s*কী\s*কাজ|রিমাইন্ডার\s*(দেখা|লিস্ট|তালিকা|আছে)|my\s*reminders|list\s*reminders/i.test(lower)) {
    const pending = state.reminders.filter((r) => r.status === 'pending');
    if (pending.length === 0) {
      return { action: 'list_reminders', reply: 'এই মুহূর্তে কোনো আসন্ন রিমাইন্ডার নেই।' };
    }
    const lines = pending.map((r, i) => `${i + 1}. ${r.title} (${new Date(r.dueAt).toLocaleString('bn-BD', { dateStyle: 'short', timeStyle: 'short' })})`);
    return { action: 'list_reminders', reply: `আপনার আসন্ন রিমাইন্ডারগুলো:\n${lines.join('\n')}` };
  }

  let dueDate = null;
  if (/আধা\s*ঘ[ণ্টন]্টা\s*(?:পর|পরে)/.test(norm)) {
    dueDate = new Date(now.getTime() + 30 * 60 * 1000);
  } else {
    const hm = norm.match(/(\d+)\s*(?:ঘ[ণ্টন]্টা|hours?|hrs?)\s*(?:(\d+)\s*(?:মিনিট|minutes?|mins?))?\s*(?:পর|পরে|later|from\s*now)?/i);
    const mm = norm.match(/(?:in\s*)?(\d+)\s*(?:মিনিট|minutes?|mins?)\s*(?:পর|পরে|later)?/i);
    if (hm) {
      const total = Number(hm[1] || 0) * 60 + Number(hm[2] || 0);
      if (total > 0) dueDate = new Date(now.getTime() + total * 60 * 1000);
    } else if (mm && Number(mm[1] || 0) > 0) {
      dueDate = new Date(now.getTime() + Number(mm[1]) * 60 * 1000);
    }
  }

  if (!dueDate) {
    let dayOffset = 0;
    if (/পরশু|day\s*after\s*tomorrow/i.test(norm)) dayOffset = 2;
    else if (/আগামীকাল|কালকে|কাল\b|tomorrow/i.test(norm)) dayOffset = 1;

    let hour = null;
    let minute = 0;
    let period = null;
    if (/সকাল|ভোর/i.test(norm)) period = 'am';
    else if (/দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|রাতে/i.test(norm)) period = 'pm';

    const frac = norm.match(/(সাড়ে|সারে|সোয়া|পৌনে)\s*(\d{1,2})\s*(?:টা|টায়|টায়)/);
    if (frac) {
      hour = Number(frac[2]);
      if (frac[1] === 'সাড়ে' || frac[1] === 'সারে') minute = 30;
      else if (frac[1] === 'সোয়া') minute = 15;
      else if (frac[1] === 'পৌনে') { hour = hour <= 1 ? 12 : hour - 1; minute = 45; }
    } else {
      const enM = norm.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
      const bnM = norm.match(/(\d{1,2})(?::(\d{2}))?\s*(?:টা|টায়|টায়|বাজে)(?:\s*(\d{1,2})\s*(?:মিনিট|টা|টার|টায়|টায়)?)?/);
      const colM = norm.match(/\b(\d{1,2}):(\d{2})\b/);
      if (enM) {
        hour = Number(enM[1]);
        minute = Number(enM[2] || 0);
        period = enM[3].toLowerCase();
      } else if (bnM) {
        hour = Number(bnM[1]);
        minute = Number(bnM[2] || bnM[3] || 0);
      } else if (colM) {
        hour = Number(colM[1]);
        minute = Number(colM[2]);
      }
    }

    if (hour !== null && hour <= 23 && minute <= 59) {
      const candidate = new Date(now);
      candidate.setDate(candidate.getDate() + dayOffset);
      candidate.setSeconds(0, 0);
      if (period === 'am') {
        const h24 = hour === 12 ? 0 : hour;
        candidate.setHours(h24, minute, 0, 0);
        if (dayOffset === 0 && candidate.getTime() <= now.getTime()) candidate.setDate(candidate.getDate() + 1);
      } else if (period === 'pm') {
        let h24 = hour < 12 ? hour + 12 : hour;
        if (/রাত|রাতে/.test(norm) && hour === 12) h24 = 0;
        candidate.setHours(h24, minute, 0, 0);
        if (dayOffset === 0 && candidate.getTime() <= now.getTime()) candidate.setDate(candidate.getDate() + 1);
      } else if (hour <= 12) {
        const amC = new Date(candidate); amC.setHours(hour === 12 ? 0 : hour, minute, 0, 0);
        const pmC = new Date(candidate); pmC.setHours(hour === 12 ? 12 : hour + 12, minute, 0, 0);
        if (dayOffset > 0) dueDate = amC;
        else if (amC.getTime() > now.getTime()) dueDate = amC;
        else if (pmC.getTime() > now.getTime()) dueDate = pmC;
        else { amC.setDate(amC.getDate() + 1); dueDate = amC; }
      } else {
        candidate.setHours(hour, minute, 0, 0);
        if (dayOffset === 0 && candidate.getTime() <= now.getTime()) candidate.setDate(candidate.getDate() + 1);
      }
      if (!dueDate) dueDate = candidate;
    }
  }

  const hasIntent = /মনে\s*করিয়|মনে\s*করাই|মনে\s*রাখ|রিমাইন্ড|অ্যালার্ম|এলার্ম|remind|alarm/i.test(lower);
  const hasRel = /মিনিট\s*(?:পর|পরে)|ঘ[ণ্টন]্টা\s*(?:পর|পরে)|minutes?\s*(?:later|from)|hours?\s*(?:later|from)/i.test(norm);
  if (dueDate && (hasIntent || hasRel)) {
    const title = norm
      .replace(/(?:আমাকে|আমায়|আমায়)?\s*(?:একটু|দয়া করে)?\s*মনে\s*করিয়ে\s*(?:দিও|দেন|দাও|দেবে|দিবেন)?/g, '')
      .replace(/remind\s*me\s*(?:to|about)?/gi, '')
      .replace(/(?:আজকে|আজ|আগামীকাল|কালকে|কাল|পরশু|tomorrow|today)/gi, '')
      .replace(/(?:ভোর|সকাল|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|রাতে)/g, '')
      .replace(/(?:সাড়ে|সারে|সোয়া|পৌনে)?\s*\d{1,2}(?::\d{2})?\s*(?:টা|টায়|টায়|বাজে|am|pm)(?:\s*\d{1,2}\s*মিনিট)?/gi, '')
      .replace(/(?:in\s*)?\d+\s*(?:ঘ[ণ্টন]্টা|মিনিট|hours?|hrs?|minutes?|mins?)\s*(?:পর|পরে|later|from\s*now)?/gi, '')
      .replace(/আধা\s*ঘ[ণ্টন]্টা\s*(?:পর|পরে)/g, '')
      .replace(/[।,!?\-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'গুরুত্বপূর্ণ কাজ';
    return {
      action: 'create_reminder',
      reminder: { title, dueAt: dueDate.toISOString() },
      reply: `ঠিক আছে (অফলাইন মোড)! "${title}" এর জন্য ${dueDate.toLocaleString('bn-BD', { dateStyle: 'short', timeStyle: 'short' })}-এ রিমাইন্ডার সেট করেছি। সময় হলেই অ্যালার্ম দেব।`
    };
  }

  if (/কয়টা\s*বাজে|সময়\s*কত|what\s*time/i.test(lower)) {
    return { action: 'chat', reply: `এখন সময় ${now.toLocaleTimeString('bn-BD', { timeStyle: 'short' })}।` };
  }
  if (/আজ(?:কের)?\s*(?:কত\s*)?তারিখ|আজ\s*(?:কী|কি)\s*বার|what\s*date/i.test(lower)) {
    return { action: 'chat', reply: `আজ ${now.toLocaleDateString('bn-BD', { dateStyle: 'full' })}।` };
  }
  if (/তোমার\s*নাম|তুমি\s*কে/i.test(lower)) {
    return { action: 'chat', reply: 'আমার নাম সাথী! এখন অফলাইন মোডে আছি, তবে আপনার রিমাইন্ডার সেট করতে ও দেখাতে পারি।' };
  }
  return null;
}

function checkDueLocalReminders() {
  const now = Date.now();
  let changed = false;
  for (const r of state.reminders) {
    if (r.status !== 'pending') continue;
    const dueMs = new Date(r.dueAt).getTime();
    if (!Number.isNaN(dueMs) && dueMs <= now) {
      r.status = 'sent';
      changed = true;
      triggerAlarmAlert(r);
      if (navigator.onLine && !String(r.id).startsWith('local-')) {
        fetch(`/api/reminders/${r.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'sent' })
        }).catch(() => {});
      }
    }
  }
  if (changed) {
    saveRemindersCache();
    renderReminders();
    syncRemindersToSw();
  }
}

function scheduleLocalTimers() {
  for (const t of localTimers.values()) clearTimeout(t);
  localTimers.clear();
  checkDueLocalReminders();
  const now = Date.now();
  for (const r of state.reminders) {
    if (r.status !== 'pending') continue;
    const ms = new Date(r.dueAt).getTime() - now;
    if (ms > 0 && ms < 24 * 60 * 60 * 1000) {
      const id = setTimeout(() => {
        checkDueLocalReminders();
      }, ms + 50);
      localTimers.set(r.id, id);
    }
  }
  syncRemindersToSw();
}

async function createReminderLocalOrOnline({ title, dueAt }) {
  const localItem = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: String(title || 'গুরুত্বপূর্ণ কাজ').trim(),
    dueAt: new Date(dueAt).toISOString(),
    status: 'pending',
    createdAt: new Date().toISOString(),
    pendingSync: true
  };
  if (navigator.onLine) {
    try {
      const res = await fetch('/api/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: localItem.title, dueAt: localItem.dueAt })
      });
      if (res.ok) {
        const data = await res.json();
        await loadReminders();
        return data.reminder;
      }
    } catch {}
  }
  state.reminders.push(localItem);
  state.reminders.sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt));
  saveRemindersCache();
  renderReminders();
  scheduleLocalTimers();
  return localItem;
}

async function updateReminderLocalOrOnline(id, patch) {
  const target = state.reminders.find((r) => r.id === id);
  if (target) {
    if (patch.status) target.status = patch.status;
    if (patch.dueAt) target.dueAt = patch.dueAt;
    if (patch.status === 'pending') firedAlarmIds.delete(id);
    saveRemindersCache();
    renderReminders();
    scheduleLocalTimers();
  }
  if (String(id).startsWith('local-')) return;
  if (navigator.onLine) {
    try {
      const res = await fetch(`/api/reminders/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      if (res.ok) {
        await loadReminders();
        return;
      }
    } catch {}
  }
  const patches = getOfflineQueue('sathi_offline_patches');
  patches.push({ id, patch });
  setOfflineQueue('sathi_offline_patches', patches);
}

async function deleteReminderLocalOrOnline(id) {
  state.reminders = state.reminders.filter((r) => r.id !== id);
  saveRemindersCache();
  renderReminders();
  scheduleLocalTimers();
  if (String(id).startsWith('local-')) return;
  if (navigator.onLine) {
    try {
      const res = await fetch(`/api/reminders/${id}`, { method: 'DELETE' });
      if (res.ok) {
        await loadReminders();
        return;
      }
    } catch {}
  }
  const dels = getOfflineQueue('sathi_offline_deletes');
  if (!dels.includes(id)) dels.push(id);
  setOfflineQueue('sathi_offline_deletes', dels);
}

async function syncOfflineReminders() {
  if (!navigator.onLine) return;
  const unsynced = state.reminders.filter((r) => r.pendingSync);
  if (unsynced.length > 0) {
    const remaining = [];
    for (const r of state.reminders) {
      if (!r.pendingSync) {
        remaining.push(r);
        continue;
      }
      try {
        const res = await fetch('/api/reminders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: r.title, dueAt: r.dueAt })
        });
        if (!res.ok) remaining.push(r);
      } catch {
        remaining.push(r);
      }
    }
    state.reminders = remaining;
    saveRemindersCache();
  }

  const patches = getOfflineQueue('sathi_offline_patches');
  if (patches.length > 0) {
    const left = [];
    for (const item of patches) {
      try {
        const res = await fetch(`/api/reminders/${item.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.patch)
        });
        if (!res.ok && res.status !== 404) left.push(item);
      } catch {
        left.push(item);
      }
    }
    setOfflineQueue('sathi_offline_patches', left);
  }

  const dels = getOfflineQueue('sathi_offline_deletes');
  if (dels.length > 0) {
    const left = [];
    for (const id of dels) {
      try {
        const res = await fetch(`/api/reminders/${id}`, { method: 'DELETE' });
        if (!res.ok && res.status !== 404) left.push(id);
      } catch {
        left.push(id);
      }
    }
    setOfflineQueue('sathi_offline_deletes', left);
  }
}

function renderReminders() {
  const pending = state.reminders.filter((r) => r.status === 'pending');
  reminderCountEl.textContent = String(pending.length);
  remindersListEl.innerHTML = '';

  if (state.reminders.length === 0) {
    remindersListEl.innerHTML = '<p style="color:#94a3b8;text-align:center;margin-top:24px;">কোনো রিমাইন্ডার নেই। চ্যাটে বলুন অথবা উপরে যোগ করুন।</p>';
    return;
  }

  for (const r of state.reminders) {
    const card = document.createElement('div');
    card.className = `reminder-item ${r.status !== 'pending' ? 'done' : ''}`;

    const info = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'reminder-title';
    title.textContent = r.title;
    const time = document.createElement('div');
    time.className = 'reminder-time';
    const dt = new Date(r.dueAt).toLocaleString('bn-BD', {
      dateStyle: 'medium',
      timeStyle: 'short'
    });
    const statusLabel = r.status === 'pending' ? 'আসন্ন' : r.status === 'sent' ? 'পাঠানো হয়েছে' : 'সম্পন্ন';
    time.textContent = `${dt} • ${statusLabel}`;
    info.append(title, time);

    const actions = document.createElement('div');
    actions.className = 'reminder-actions';
    if (r.status === 'pending') {
      const doneBtn = document.createElement('button');
      doneBtn.className = 'small-btn';
      doneBtn.textContent = '✓';
      doneBtn.title = 'সম্পন্ন';
      doneBtn.onclick = () => updateReminderLocalOrOnline(r.id, { status: 'done' });
      actions.appendChild(doneBtn);
    }
    const delBtn = document.createElement('button');
    delBtn.className = 'small-btn';
    delBtn.textContent = '🗑';
    delBtn.title = 'মুছুন';
    delBtn.onclick = () => deleteReminderLocalOrOnline(r.id);
    actions.appendChild(delBtn);

    card.append(info, actions);
    remindersListEl.appendChild(card);
  }
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.includes('application/json')) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function loadReminders() {
  try {
    const data = await fetchJsonWithTimeout('/api/reminders', {}, 7000);
    const localPending = state.reminders.filter((r) => r.pendingSync);
    const serverList = data.reminders || [];
    state.reminders = [...serverList, ...localPending].sort(
      (a, b) => new Date(a.dueAt) - new Date(b.dueAt)
    );
    saveRemindersCache();
    renderReminders();
    scheduleLocalTimers();
    return true;
  } catch {
    renderReminders();
    scheduleLocalTimers();
    return false;
  }
}

function setLiveUi(mode, statusText, subtitleText) {
  liveOrb.className = `live-orb ${mode}`;
  liveOrb.textContent = mode === 'listening' ? '🎙️' : mode === 'speaking' ? '🔊' : '💭';
  if (statusText) liveStatusText.textContent = statusText;
  if (subtitleText !== undefined) liveSubtitle.textContent = subtitleText;

  if (mode === 'listening') {
    interruptLiveBtn.className = 'live-answer-btn';
    interruptLiveBtn.textContent = '✅ কথা শেষ / উত্তর দিন';
    interruptLiveBtn.disabled = false;
  } else if (mode === 'thinking') {
    interruptLiveBtn.className = 'secondary-btn';
    interruptLiveBtn.textContent = '⏳ উত্তর আনছি...';
    interruptLiveBtn.disabled = true;
  } else if (mode === 'speaking') {
    interruptLiveBtn.className = 'secondary-btn';
    interruptLiveBtn.textContent = '✋ কথা থামান';
    interruptLiveBtn.disabled = false;
  }
}

async function sendUserMessage(text, { fromLive = false } = {}) {
  const clean = text.trim();
  if (!clean) return;

  if (fromLive) {
    state.liveBusy = true;
    setLiveUi('thinking', 'সাথী ভাবছে...', `আপনি: "${clean}"`);
  }

  appendMessage('user', clean);
  state.history.push({ role: 'user', text: clean });
  saveHistory();

  const typingEl = appendTypingIndicator();
  const tzOffsetMinutes = -new Date().getTimezoneOffset();

  const handleOfflineReply = async () => {
    const offline = parseOfflineReminderOrChat(clean);
    typingEl.remove();
    if (offline) {
      if (offline.action === 'create_reminder' && offline.reminder) {
        await createReminderLocalOrOnline(offline.reminder);
      }
      appendMessage('assistant', offline.reply, 'সাথী (অফলাইন মোড)');
      state.history.push({ role: 'assistant', text: offline.reply });
      saveHistory();
      if (fromLive) {
        setLiveUi('speaking', 'সাথী বলছে (অফলাইন)...', offline.reply);
        await fallbackBrowserSpeak(offline.reply);
        state.liveBusy = false;
        if (state.liveCallActive) setTimeout(() => startLiveListening(), 200);
      }
      return true;
    }
    return false;
  };

  if (!navigator.onLine) {
    if (await handleOfflineReply()) return;
    typingEl.remove();
    const offlineMsg = 'আপনি এখন অফলাইনে আছেন। অফলাইনেও আমাকে দিয়ে রিমাইন্ডার সেট করাতে পারেন (যেমন: "৫ মিনিট পর মনে করিয়ে দিও")।';
    appendMessage('assistant', offlineMsg, 'সাথী (অফলাইন মোড)');
    if (fromLive) {
      setLiveUi('speaking', 'অফলাইন মোড', offlineMsg);
      await fallbackBrowserSpeak(offlineMsg);
      state.liveBusy = false;
      if (state.liveCallActive) setTimeout(() => startLiveListening(), 1000);
    }
    return;
  }

  try {
    let data = null;
    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: clean,
            history: state.history.slice(-8),
            apiKey: state.geminiApiKey,
            tzOffsetMinutes,
            fromLive: Boolean(fromLive),
            withAudio: Boolean(fromLive || state.autoSpeak)
          })
        });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!res.ok || !ct.includes('application/json')) {
          if (attempt < maxAttempts && (res.status >= 502 || res.status === 0)) {
            typingEl.textContent = 'সার্ভার জেগে উঠছে, উত্তর আনা হচ্ছে...';
            await new Promise((r) => setTimeout(r, 2000));
            continue;
          }
          throw new Error(`Server error ${res.status}`);
        }
        data = await res.json();
        break;
      } catch (err) {
        if (!navigator.onLine) throw err;
        if (attempt < maxAttempts) {
          typingEl.textContent = 'সার্ভারের সাথে সংযোগ হচ্ছে, একটু অপেক্ষা করুন...';
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        throw err;
      }
    }

    typingEl.remove();
    setStatusBadge('অনলাইন • প্রস্তুত');

    if (data.aiError && data.provider !== 'gemini') {
      console.warn('Assistant fallback reason:', data.aiError);
    }

    const providerLabel = data.provider === 'gemini'
      ? (data.webSearched ? 'সাথী (🌐 লাইভ তথ্য + Gemini)' : 'সাথী (Gemini AI)')
      : 'সাথী (লোকাল মোড)';
    const { speakBtn } = appendMessage('assistant', data.reply, providerLabel, data.sources || []);
    state.history.push({ role: 'assistant', text: data.reply });
    saveHistory();

    if (data.createdReminder || data.cancelledReminder) {
      loadReminders();
    }
    if (data.createdNote || data.updatedNote || data.deletedNote) {
      loadNotes();
    }

    const playReply = async () => {
      if (data.audioBase64) {
        const blob = base64ToBlob(data.audioBase64, data.audioMimeType || 'audio/wav');
        await playAudioBlob(blob, speakBtn);
        return;
      }
      const played = await speakText(data.reply, speakBtn);
      if (!played && fromLive && state.liveCallActive) {
        await fallbackBrowserSpeak(data.reply);
      }
    };

    if (fromLive) {
      if (!state.liveCallActive) {
        state.liveBusy = false;
        return;
      }
      setLiveUi('speaking', 'সাথী বলছে...', data.reply);
      await playReply();
      state.liveBusy = false;
      if (state.liveCallActive) {
        setTimeout(() => startLiveListening(), 200);
      }
    } else if (state.autoSpeak && (data.audioBase64 || data.reply.length <= 360)) {
      playReply();
    }
  } catch {
    if (await handleOfflineReply()) return;
    typingEl.remove();
    const errMsg = 'সার্ভারের সাথে সংযোগ পাওয়া যাচ্ছে না।';
    appendMessage('assistant', errMsg);
    if (fromLive) {
      setLiveUi('speaking', 'সংযোগ সমস্যা', errMsg);
      state.liveBusy = false;
      if (state.liveCallActive) {
        setTimeout(() => startLiveListening(), 1000);
      }
    }
  }
}

// Tabs
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(`${btn.dataset.tab}Tab`).classList.add('active');
  });
});

// Quick chips
document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => sendUserMessage(chip.dataset.text));
});

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const val = chatInput.value;
  chatInput.value = '';
  sendUserMessage(val);
});

// Manual reminder form
document.getElementById('manualReminderForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = document.getElementById('manualTitle').value.trim();
  const timeVal = document.getElementById('manualTime').value;
  if (!title || !timeVal) return;
  await createReminderLocalOrOnline({ title, dueAt: new Date(timeVal).toISOString() });
  document.getElementById('manualTitle').value = '';
});

// Voice Recognition (single tap + Live Call loop)
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let liveCommittedBuffer = '';
let liveSessionFinal = '';
let liveInterimBuffer = '';

function resetLiveBuffers() {
  liveCommittedBuffer = '';
  liveSessionFinal = '';
  liveInterimBuffer = '';
}

function getLiveBufferedText() {
  return `${liveCommittedBuffer} ${liveSessionFinal} ${liveInterimBuffer}`.trim();
}

function startLiveListening() {
  if (!recognition || !state.liveCallActive || state.liveBusy || state.isListening) return;
  try {
    recognition.lang = state.voiceLang;
    recognition.continuous = true;
    recognition.interimResults = true;
    state.isListening = true;
    const existingText = getLiveBufferedText();
    setLiveUi(
      'listening',
      'শুনছি... কথা বলুন',
      existingText || 'কথা বলা শেষ হলে নিচে "✅ কথা শেষ / উত্তর দিন" চাপুন'
    );
    recognition.start();
  } catch {
    state.isListening = false;
  }
}

function submitLiveTranscript() {
  if (!state.liveCallActive || state.liveBusy) return;
  const spoken = getLiveBufferedText();
  if (!spoken) {
    liveSubtitle.textContent = 'এখনো কিছু শোনা যায়নি — কথা বলে আবার চাপুন';
    return;
  }

  resetLiveBuffers();
  state.liveBusy = true;
  state.isListening = false;
  try { recognition?.abort(); } catch {}
  sendUserMessage(spoken, { fromLive: true });
}

function stopLiveCall() {
  state.liveCallActive = false;
  state.liveBusy = false;
  state.isListening = false;
  resetLiveBuffers();
  try { recognition?.abort(); } catch {}
  stopCurrentSpeech();
  liveModal.classList.add('hidden');
}

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.maxAlternatives = 1;

  recognition.onresult = (event) => {
    if (state.liveCallActive) {
      if (state.liveBusy) return;
      let sessionFinal = '';
      let sessionInterim = '';
      for (let i = 0; i < event.results.length; i++) {
        const t = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          sessionFinal += (sessionFinal ? ' ' : '') + t;
        } else {
          sessionInterim += (sessionInterim ? ' ' : '') + t;
        }
      }
      liveSessionFinal = sessionFinal.trim();
      liveInterimBuffer = sessionInterim.trim();
      const combined = getLiveBufferedText();
      if (combined) {
        liveSubtitle.textContent = combined;
      }
      return;
    }

    let finalText = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      if (event.results[i].isFinal) {
        finalText += (finalText ? ' ' : '') + (event.results[i][0]?.transcript || '');
      }
    }
    if (finalText.trim()) {
      state.isListening = false;
      try { recognition.stop(); } catch {}
      sendUserMessage(finalText.trim(), { fromLive: false });
    }
  };

  recognition.onend = () => {
    state.isListening = false;
    micBtn.classList.remove('listening');
    if (state.liveCallActive && !state.liveBusy) {
      const pending = `${liveSessionFinal} ${liveInterimBuffer}`.trim();
      if (pending) {
        liveCommittedBuffer = `${liveCommittedBuffer} ${pending}`.trim();
      }
      liveSessionFinal = '';
      liveInterimBuffer = '';
      setTimeout(() => startLiveListening(), 250);
    }
  };

  recognition.onerror = (ev) => {
    state.isListening = false;
    micBtn.classList.remove('listening');
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
      if (state.liveCallActive) {
        alert('মাইক্রোফোন ব্যবহারের অনুমতি পাওয়া যায়নি। ব্রাউজার সেটিংস থেকে Microphone Allow করুন।');
        stopLiveCall();
      }
    } else if (state.liveCallActive && ev.error === 'audio-capture') {
      liveSubtitle.textContent = 'মাইক্রোফোন পাওয়া যায়নি — ডিভাইসের মাইক্রোফোন চেক করুন।';
    }
  };

  micBtn.addEventListener('click', () => {
    stopCurrentSpeech();
    if (state.isListening) {
      recognition.stop();
      return;
    }
    recognition.lang = state.voiceLang;
    recognition.continuous = false;
    recognition.interimResults = false;
    state.isListening = true;
    micBtn.classList.add('listening');
    recognition.start();
  });

  liveCallBtn.addEventListener('click', () => {
    // Unlock browser audio context on direct tap so mobile playback works smoothly
    playAlarmChime();
    stopCurrentSpeech();
    resetLiveBuffers();
    state.liveCallActive = true;
    state.liveBusy = false;
    liveModal.classList.remove('hidden');
    startLiveListening();
  });
} else {
  micBtn.title = 'এই ব্রাউজারে ভয়েস ইনপুট সাপোর্ট নেই';
  micBtn.style.opacity = '0.5';
  liveCallBtn.addEventListener('click', () => {
    alert('লাইভ ভয়েস কলের জন্য Google Chrome বা Microsoft Edge ব্রাউজার ব্যবহার করুন।');
  });
}

interruptLiveBtn.addEventListener('click', () => {
  if (!state.liveCallActive) return;
  if (!state.liveBusy) {
    // User finished speaking -> immediately send accumulated speech for an answer
    submitLiveTranscript();
    return;
  }
  // If Saathi is currently speaking, interrupt and resume listening for next question
  stopCurrentSpeech();
  resetLiveBuffers();
  state.liveBusy = false;
  startLiveListening();
});

endLiveBtn.addEventListener('click', stopLiveCall);

// Web Push subscription
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

async function enableOnlinePush() {
  if (!('serviceWorker' in navigator) || !('Notification' in window)) {
    alert('এই ব্রাউজারে Push Notification সাপোর্ট করে না। Settings-এ ntfy.sh বা Telegram ব্যবহার করতে পারেন।');
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    alert('নোটিফিকেশন পারমিশন দেওয়া হয়নি।');
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  if ('PushManager' in window) {
    try {
      const { publicKey } = await (await fetch('/api/vapid-public-key')).json();
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      });
      await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub)
      });
      pushBtn.textContent = '🔕';
      alert('অনলাইন Push রিমাইন্ডার চালু হয়েছে!');
    } catch {
      alert('HTTPS ছাড়া মোবাইলে Push বন্ধ থাকতে পারে। লোকাল নোটিফিকেশন চালু আছে, আর দূর থেকে পেতে Settings-এ ntfy.sh ব্যবহার করুন।');
    }
  }
}

pushBtn.addEventListener('click', enableOnlinePush);

let geminiCheckTimer = null;

async function checkGeminiApiStatus(keyOverride) {
  if (!geminiStatusBadge) return;
  geminiStatusBadge.className = 'api-status-badge checking';
  geminiStatusBadge.textContent = '⏳ যাচাই হচ্ছে...';
  try {
    const res = await fetch('/api/gemini-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: typeof keyOverride === 'string' ? keyOverride.trim() : state.geminiApiKey })
    });
    const data = await res.json();
    if (data.active) {
      geminiStatusBadge.className = 'api-status-badge active';
      geminiStatusBadge.textContent = '🟢 একটিভ';
    } else {
      geminiStatusBadge.className = 'api-status-badge deactive';
      geminiStatusBadge.textContent = '🔴 ডি একটিভ';
    }
  } catch {
    geminiStatusBadge.className = 'api-status-badge deactive';
    geminiStatusBadge.textContent = '🔴 ডি একটিভ';
  }
}

geminiKeyInput.addEventListener('input', () => {
  clearTimeout(geminiCheckTimer);
  geminiCheckTimer = setTimeout(() => {
    checkGeminiApiStatus(geminiKeyInput.value);
  }, 500);
});

// Settings modal
document.getElementById('settingsBtn').addEventListener('click', async () => {
  geminiKeyInput.value = state.geminiApiKey;
  voiceLangSelect.value = state.voiceLang;
  voiceNameSelect.value = state.voiceName;
  if (fontFamilySelect) fontFamilySelect.value = state.fontFamily;
  autoSpeakCheck.checked = state.autoSpeak;
  try {
    const s = await (await fetch('/api/settings')).json();
    ntfyInput.value = s.ntfyTopic || '';
    tgChatInput.value = s.telegramChatId || '';
    if (s.voiceName) voiceNameSelect.value = s.voiceName;
  } catch {}
  settingsModal.classList.remove('hidden');
  checkGeminiApiStatus(geminiKeyInput.value);
});

document.getElementById('closeSettingsBtn').addEventListener('click', () => {
  settingsModal.classList.add('hidden');
});

settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  state.geminiApiKey = geminiKeyInput.value.trim();
  state.voiceLang = voiceLangSelect.value;
  state.voiceName = voiceNameSelect.value;
  if (fontFamilySelect) state.fontFamily = fontFamilySelect.value;
  state.autoSpeak = autoSpeakCheck.checked;
  localStorage.setItem('sathi_gemini_key', state.geminiApiKey);
  localStorage.setItem('sathi_voice_lang', state.voiceLang);
  localStorage.setItem('sathi_voice_name', state.voiceName);
  localStorage.setItem('sathi_font_family', state.fontFamily);
  localStorage.setItem('sathi_auto_speak_v2', String(state.autoSpeak));
  applyFontFamily(state.fontFamily);

  const payload = {
    ntfyTopic: ntfyInput.value.trim(),
    telegramChatId: tgChatInput.value.trim(),
    voiceName: state.voiceName
  };
  if (state.geminiApiKey) payload.geminiApiKey = state.geminiApiKey;
  if (tgTokenInput.value.trim()) payload.telegramBotToken = tgTokenInput.value.trim();

  await fetch('/api/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  settingsModal.classList.add('hidden');
  checkGeminiApiStatus(state.geminiApiKey);
  appendMessage('assistant', 'সেটিংস সেভ করা হয়েছে!');
});

document.getElementById('testNotifBtn').addEventListener('click', async () => {
  await fetch('/api/test-notification', { method: 'POST' });
});

// Alarm modal actions
document.getElementById('dismissAlarmBtn').addEventListener('click', async () => {
  alarmModal.classList.add('hidden');
  stopCurrentSpeech();
  if (activeAlarmReminder && !String(activeAlarmReminder.id).startsWith('test-')) {
    await updateReminderLocalOrOnline(activeAlarmReminder.id, { status: 'done' });
  }
});

document.getElementById('snoozeAlarmBtn').addEventListener('click', async () => {
  alarmModal.classList.add('hidden');
  stopCurrentSpeech();
  if (activeAlarmReminder && !String(activeAlarmReminder.id).startsWith('test-')) {
    const snoozeAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    await updateReminderLocalOrOnline(activeAlarmReminder.id, { dueAt: snoozeAt, status: 'pending' });
  }
});

// PWA install prompt
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  installBtn.classList.remove('hidden');
});

installBtn.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  installBtn.classList.add('hidden');
});

// SSE connection for real-time reminder alarm
let activeEventSource = null;

function connectSse() {
  if (activeEventSource) {
    activeEventSource.close();
    activeEventSource = null;
  }
  const es = new EventSource('/api/events');
  activeEventSource = es;
  es.addEventListener('reminder-due', (e) => {
    try {
      const data = JSON.parse(e.data);
      triggerAlarmAlert(data);
      loadReminders();
    } catch {}
  });
  es.onerror = () => {
    if (!navigator.onLine) {
      setStatusBadge('অফলাইন মোড', 'offline');
    } else {
      setStatusBadge('পুনঃসংযোগ হচ্ছে...', 'waking');
    }
  };
  es.addEventListener('connected', () => {
    setStatusBadge('অনলাইন • প্রস্তুত');
  });
}

// Notes & Ledger Logic
function formatTaka(amount) {
  return `৳ ${Number(amount || 0).toLocaleString('bn-BD')}`;
}

function formatBnDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('bn-BD', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

function showBoxError(el, msg) {
  if (!msg) {
    el.textContent = '';
    el.classList.add('hidden');
    return;
  }
  el.textContent = msg;
  el.classList.remove('hidden');
}

function askDeleteConfirm(title, message) {
  return new Promise((resolve) => {
    confirmTitleEl.textContent = title || 'নিশ্চিত করুন';
    confirmMessageEl.textContent = message || 'আপনি কি এটি মুছে ফেলতে চান?';
    confirmModal.classList.remove('hidden');

    const cleanup = (result) => {
      confirmModal.classList.add('hidden');
      confirmOkBtn.onclick = null;
      confirmCancelBtn.onclick = null;
      confirmModal.onclick = null;
      resolve(result);
    };

    confirmOkBtn.onclick = () => cleanup(true);
    confirmCancelBtn.onclick = () => cleanup(false);
    confirmModal.onclick = (e) => {
      if (e.target === confirmModal) cleanup(false);
    };
  });
}

function resetGeneralForm(hide = true) {
  state.editingGeneralId = null;
  generalFormHeading.textContent = 'নতুন সাধারণ নোট';
  saveGeneralBtn.textContent = 'সেভ করুন';
  generalNoteTitle.value = '';
  generalNoteContent.value = '';
  showBoxError(generalNoteError, '');
  if (hide) generalNoteForm.classList.add('hidden');
}

function resetAccountForm(hide = true) {
  state.editingAccountId = null;
  accountFormHeading.textContent = 'নতুন হিসাব যোগ করুন';
  saveAccountBtn.textContent = 'সেভ করুন';
  accountTitleInput.value = '';
  accountTypeSelect.value = 'payable';
  accountAmountInput.value = '';
  accountAmountInput.disabled = false;
  accountContentInput.value = '';
  showBoxError(accountFormError, '');
  if (hide) accountCreateForm.classList.add('hidden');
}

function startEditGeneralNote(note) {
  state.editingGeneralId = note.id;
  generalFormHeading.textContent = `এডিট করুন: ${note.title}`;
  saveGeneralBtn.textContent = 'আপডেট করুন';
  generalNoteTitle.value = note.title;
  generalNoteContent.value = note.content || '';
  showBoxError(generalNoteError, '');
  generalNoteForm.classList.remove('hidden');
  generalNoteTitle.focus();
}

function startEditAccount(note) {
  state.noteMode = 'accounts';
  state.selectedAccountId = null;
  state.editingAccountId = note.id;
  accountFormHeading.textContent = `হিসাব এডিট করুন: ${note.title}`;
  saveAccountBtn.textContent = 'আপডেট করুন';
  accountTitleInput.value = note.title;
  accountTypeSelect.value = note.type === 'receivable' ? 'receivable' : 'payable';
  accountAmountInput.value = String(note.amount || 0);
  accountContentInput.value = note.content || '';
  showBoxError(accountFormError, '');
  renderNotes();
  accountCreateForm.classList.remove('hidden');
  accountTitleInput.focus();
}

function setNoteMode(mode) {
  state.noteMode = mode;
  if (mode === 'accounts') {
    state.selectedAccountId = null;
  }
  document.querySelectorAll('.note-mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
  renderNotes();
}

function renderGeneralNotes(generalNotes) {
  generalNotesList.innerHTML = '';
  if (generalNotes.length === 0) {
    generalNotesList.innerHTML = '<p style="color:#94a3b8;text-align:center;margin-top:24px;">কোনো সাধারণ নোট নেই। "+ নতুন নোট" চাপুন।</p>';
    return;
  }

  for (const n of generalNotes) {
    const card = document.createElement('div');
    card.className = 'note-item';

    const head = document.createElement('div');
    head.className = 'note-head';
    const titleEl = document.createElement('div');
    titleEl.className = 'note-title';
    titleEl.textContent = n.title;
    const badge = document.createElement('span');
    badge.className = 'note-badge general';
    badge.textContent = '📝 সাধারণ নোট';
    head.append(titleEl, badge);
    card.appendChild(head);

    if (n.content) {
      const body = document.createElement('div');
      body.className = 'note-content';
      body.textContent = n.content;
      card.appendChild(body);
    }

    const foot = document.createElement('div');
    foot.className = 'note-foot';
    const dateEl = document.createElement('span');
    dateEl.className = 'note-date';
    dateEl.textContent = formatBnDateTime(n.updatedAt || n.createdAt);

    const actions = document.createElement('div');
    actions.className = 'reminder-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'small-btn';
    editBtn.textContent = '✏️';
    editBtn.title = 'এডিট করুন';
    editBtn.onclick = () => startEditGeneralNote(n);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'small-btn';
    delBtn.textContent = '🗑';
    delBtn.title = 'মুছুন';
    delBtn.onclick = async () => {
      const ok = await askDeleteConfirm(
        'নোট মুছবেন?',
        `"${n.title}" নোটটি স্থায়ীভাবে মুছে ফেলতে চান?`
      );
      if (!ok) return;
      await fetch(`/api/notes/${n.id}`, { method: 'DELETE' });
      if (state.editingGeneralId === n.id) resetGeneralForm(true);
      loadNotes();
    };

    actions.append(editBtn, delBtn);
    foot.append(dateEl, actions);
    card.appendChild(foot);
    generalNotesList.appendChild(card);
  }
}

function renderAccountsList(accounts) {
  accountsList.innerHTML = '';
  if (accounts.length === 0) {
    accountsList.innerHTML = '<p style="color:#94a3b8;text-align:center;margin-top:24px;">কোনো হিসাব নেই। "+ নতুন হিসাব" চাপুন।</p>';
    return;
  }

  for (const n of accounts) {
    const card = document.createElement('div');
    card.className = `note-item account-card ${n.settled ? 'settled' : ''}`;
    card.onclick = () => {
      state.selectedAccountId = n.id;
      renderNotes();
    };

    const head = document.createElement('div');
    head.className = 'note-head';
    const titleEl = document.createElement('div');
    titleEl.className = 'note-title';
    titleEl.textContent = n.title;

    const badge = document.createElement('span');
    badge.className = `note-badge ${n.type || 'payable'}`;
    if (n.amount === 0) {
      badge.textContent = `✓ সমান • ${formatTaka(0)}`;
    } else if (n.type === 'receivable') {
      badge.textContent = `আমি পাবো • ব্যালান্স: ${formatTaka(n.amount)}`;
    } else {
      badge.textContent = `আমার কাছে পাবে • ব্যালান্স: ${formatTaka(n.amount)}`;
    }
    head.append(titleEl, badge);
    card.appendChild(head);

    if (n.content) {
      const body = document.createElement('div');
      body.className = 'note-content';
      body.textContent = n.content;
      card.appendChild(body);
    }

    const foot = document.createElement('div');
    foot.className = 'note-foot';
    const count = Array.isArray(n.entries) ? n.entries.length : 0;
    const dateEl = document.createElement('span');
    dateEl.className = 'note-date';
    dateEl.textContent = `${count}টি লেনদেন • ${formatBnDateTime(n.updatedAt || n.createdAt)}`;

    const openHint = document.createElement('span');
    openHint.className = 'note-date';
    openHint.style.color = 'var(--accent)';
    openHint.textContent = 'হিসাব খুলুন →';

    foot.append(dateEl, openHint);
    card.appendChild(foot);
    accountsList.appendChild(card);
  }
}

function renderAccountDetail(account) {
  const entries = Array.isArray(account.entries) ? account.entries : [];
  let totalAdd = 0;
  let totalSub = 0;
  for (const e of entries) {
    if (e.op === 'sub') totalSub += Number(e.amount || 0);
    else totalAdd += Number(e.amount || 0);
  }

  const balanceClass = account.amount === 0
    ? 'zero'
    : account.type === 'receivable'
      ? 'receivable'
      : 'payable';
  const statusLabel = account.amount === 0
    ? 'হিসাব সমান / পরিশোধিত'
    : account.type === 'receivable'
      ? 'আমি পাবো'
      : 'আমার কাছে পাবে';

  accountBalanceCard.innerHTML = '';
  const h2 = document.createElement('h2');
  h2.textContent = account.title;
  const bal = document.createElement('div');
  bal.className = `balance-big ${balanceClass}`;
  bal.textContent = `ব্যালান্স: ${formatTaka(account.amount)} (${statusLabel})`;
  const stats = document.createElement('div');
  stats.className = 'ledger-stats';
  stats.textContent = `➕ মোট যোগ: ${formatTaka(totalAdd)} • ➖ মোট দেওয়া/বিয়োগ: ${formatTaka(totalSub)} • লেনদেন: ${entries.length}টি`;
  accountBalanceCard.append(h2, bal, stats);
  if (account.content) {
    const desc = document.createElement('div');
    desc.className = 'note-date';
    desc.textContent = account.content;
    accountBalanceCard.appendChild(desc);
  }

  accountEntriesList.innerHTML = '';
  if (entries.length === 0) {
    accountEntriesList.innerHTML = '<p style="color:#94a3b8;text-align:center;margin-top:20px;">এখনো কোনো লেনদেন এন্ট্রি হয়নি। উপরে টাকার পরিমাণ লিখে যোগ বা বিয়োগ করুন।</p>';
    return;
  }

  for (const entry of [...entries].reverse()) {
    const row = document.createElement('div');
    row.className = 'entry-card';

    const info = document.createElement('div');
    info.className = 'entry-card-info';
    const title = document.createElement('div');
    title.className = `entry-card-title entry-op ${entry.op === 'sub' ? 'sub' : 'add'}`;
    title.textContent = `${entry.op === 'sub' ? '💸 দিলাম / বিয়োগ' : '➕ যোগ'}: ${formatTaka(entry.amount)}${entry.note ? ` — ${entry.note}` : ''}`;
    const time = document.createElement('div');
    time.className = 'entry-card-time';
    time.textContent = `📅 ${formatBnDateTime(entry.at)}`;
    info.append(title, time);

    const right = document.createElement('div');
    right.className = 'entry-card-right';
    const balAfter = document.createElement('div');
    balAfter.className = 'entry-card-balance';
    balAfter.textContent = entry.balanceAfter !== undefined ? `ব্যালান্স\n${formatTaka(entry.balanceAfter)}` : '';
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'small-btn';
    delBtn.textContent = '✕';
    delBtn.title = 'এই লেনদেনটি মুছুন';
    delBtn.onclick = async () => {
      const opLabel = entry.op === 'sub' ? 'দিলাম / বিয়োগ' : 'যোগ';
      const noteInfo = entry.note ? ` (${entry.note})` : '';
      const ok = await askDeleteConfirm(
        'লেনদেন মুছবেন?',
        `${opLabel}: ${formatTaka(entry.amount)}${noteInfo}\nএই এন্ট্রিটি মুছে দিলে ব্যালান্স পুনরায় হিসাব হবে। আপনি কি নিশ্চিত?`
      );
      if (!ok) return;
      await fetch(`/api/notes/${account.id}/entries/${entry.id}`, { method: 'DELETE' });
      loadNotes();
    };
    right.append(balAfter, delBtn);

    row.append(info, right);
    accountEntriesList.appendChild(row);
  }
}

function renderNotes() {
  const generalNotes = state.notes.filter((n) => n.type === 'general');
  const accounts = state.notes.filter((n) => n.type === 'receivable' || n.type === 'payable');

  noteCountEl.textContent = String(state.notes.length);
  generalNoteCountEl.textContent = String(generalNotes.length);
  accountNoteCountEl.textContent = String(accounts.length);

  const isGeneral = state.noteMode === 'general';
  generalNotesView.classList.toggle('hidden', !isGeneral);
  accountsView.classList.toggle('hidden', isGeneral);

  if (isGeneral) {
    renderGeneralNotes(generalNotes);
    return;
  }

  const selected = state.selectedAccountId
    ? accounts.find((a) => a.id === state.selectedAccountId)
    : null;

  if (selected) {
    accountsListView.classList.add('hidden');
    accountDetailView.classList.remove('hidden');
    renderAccountDetail(selected);
  } else {
    state.selectedAccountId = null;
    accountDetailView.classList.add('hidden');
    accountsListView.classList.remove('hidden');
    renderAccountsList(accounts);
  }
}

async function loadNotes() {
  try {
    const data = await fetchJsonWithTimeout('/api/notes', {}, 7000);
    state.notes = data.notes || [];
    saveNotesCache();
    renderNotes();
    return true;
  } catch {
    renderNotes();
    return false;
  }
}

document.querySelectorAll('.note-mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => setNoteMode(btn.dataset.mode));
});

openNewGeneralBtn.addEventListener('click', () => {
  resetGeneralForm(false);
  generalNoteForm.classList.remove('hidden');
  generalNoteTitle.focus();
});

cancelGeneralBtn.addEventListener('click', () => resetGeneralForm(true));

generalNoteForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showBoxError(generalNoteError, '');
  const title = generalNoteTitle.value.trim().replace(/\s+/g, ' ');
  const content = generalNoteContent.value.trim();

  if (!title) {
    showBoxError(generalNoteError, 'অনুগ্রহ করে নোটের নাম লিখুন।');
    return;
  }
  const dup = state.notes.some(
    (n) => n.id !== state.editingGeneralId && n.title.trim().toLowerCase() === title.toLowerCase()
  );
  if (dup) {
    showBoxError(generalNoteError, `"${title}" নামে আগেই একটি নোট আছে। আলাদা নাম দিন।`);
    return;
  }

  try {
    const isEdit = Boolean(state.editingGeneralId);
    const url = isEdit ? `/api/notes/${state.editingGeneralId}` : '/api/notes';
    const res = await fetch(url, {
      method: isEdit ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, type: 'general', amount: 0, content })
    });
    const data = await res.json();
    if (!res.ok) {
      showBoxError(generalNoteError, data.error || 'নোট সেভ করা যায়নি।');
      return;
    }
    resetGeneralForm(true);
    await loadNotes();
  } catch {
    showBoxError(generalNoteError, 'সার্ভারের সাথে সংযোগ পাওয়া যাচ্ছে না।');
  }
});

openNewAccountBtn.addEventListener('click', () => {
  resetAccountForm(false);
  accountCreateForm.classList.remove('hidden');
  accountTitleInput.focus();
});

cancelAccountBtn.addEventListener('click', () => resetAccountForm(true));

accountCreateForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showBoxError(accountFormError, '');
  const title = accountTitleInput.value.trim().replace(/\s+/g, ' ');
  const type = accountTypeSelect.value;
  const amount = Number(accountAmountInput.value || 0);
  const content = accountContentInput.value.trim();

  if (!title) {
    showBoxError(accountFormError, 'অনুগ্রহ করে হিসাবের নাম লিখুন।');
    return;
  }
  if (Number.isNaN(amount) || amount < 0) {
    showBoxError(accountFormError, 'সঠিক টাকার পরিমাণ লিখুন।');
    return;
  }
  const dup = state.notes.some(
    (n) => n.id !== state.editingAccountId && n.title.trim().toLowerCase() === title.toLowerCase()
  );
  if (dup) {
    showBoxError(accountFormError, `"${title}" নামে আগেই একটি হিসাব/নোট আছে। আলাদা নাম দিন।`);
    return;
  }

  try {
    const isEdit = Boolean(state.editingAccountId);
    const url = isEdit ? `/api/notes/${state.editingAccountId}` : '/api/notes';
    const res = await fetch(url, {
      method: isEdit ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, type, amount, content })
    });
    const data = await res.json();
    if (!res.ok) {
      showBoxError(accountFormError, data.error || 'হিসাব সেভ করা যায়নি।');
      return;
    }
    resetAccountForm(true);
    state.selectedAccountId = data.note?.id || null;
    await loadNotes();
  } catch {
    showBoxError(accountFormError, 'সার্ভারের সাথে সংযোগ পাওয়া যাচ্ছে না।');
  }
});

backToAccountsBtn.addEventListener('click', () => {
  state.selectedAccountId = null;
  renderNotes();
});

editOpenAccountBtn.addEventListener('click', () => {
  const acc = state.notes.find((n) => n.id === state.selectedAccountId);
  if (acc) startEditAccount(acc);
});

deleteOpenAccountBtn.addEventListener('click', async () => {
  const id = state.selectedAccountId;
  if (!id) return;
  const acc = state.notes.find((n) => n.id === id);
  const ok = await askDeleteConfirm(
    'হিসাব মুছবেন?',
    `"${acc?.title || 'এই'}" হিসাব এবং এর সব লেনদেনের ইতিহাস স্থায়ীভাবে মুছে যাবে। আপনি কি নিশ্চিত?`
  );
  if (!ok) return;
  await fetch(`/api/notes/${id}`, { method: 'DELETE' });
  state.selectedAccountId = null;
  loadNotes();
});

async function submitAccountTransaction(op) {
  const id = state.selectedAccountId;
  if (!id) return;
  const amount = Number(ledgerTxAmount.value || 0);
  if (!amount || amount <= 0) {
    ledgerTxAmount.focus();
    return;
  }
  ledgerSubBtn.disabled = true;
  ledgerAddBtn.disabled = true;
  try {
    const res = await fetch(`/api/notes/${id}/entries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        op,
        amount,
        note: ledgerTxNote.value.trim()
      })
    });
    if (res.ok) {
      ledgerTxAmount.value = '';
      ledgerTxNote.value = '';
      await loadNotes();
    }
  } finally {
    ledgerSubBtn.disabled = false;
    ledgerAddBtn.disabled = false;
  }
}

ledgerSubBtn.addEventListener('click', () => submitAccountTransaction('sub'));
ledgerAddBtn.addEventListener('click', () => submitAccountTransaction('add'));

let isServerConnected = false;
let isWakingUp = false;

async function wakeUpServerAndInit() {
  renderReminders();
  renderNotes();
  scheduleLocalTimers();

  if (!navigator.onLine) {
    isServerConnected = false;
    setStatusBadge('অফলাইন মোড', 'offline');
    return;
  }
  if (isWakingUp) return;
  isWakingUp = true;

  try {
    for (let attempt = 1; attempt <= 24; attempt++) {
      try {
        await fetchJsonWithTimeout('/api/ping', { cache: 'no-store' }, 5000);
        isServerConnected = true;
        setStatusBadge('অনলাইন • প্রস্তুত');
        await syncOfflineReminders();
        await Promise.all([loadReminders(), loadNotes()]);
        connectSse();
        return;
      } catch {
        isServerConnected = false;
        setStatusBadge(
          attempt === 1 ? 'সার্ভার চালু হচ্ছে...' : `সার্ভার জেগে উঠছে... (${attempt})`,
          'waking'
        );
        await new Promise((r) => setTimeout(r, 2500));
      }
    }
    setStatusBadge('সার্ভার সাড়া দিচ্ছে না', 'offline');
  } finally {
    isWakingUp = false;
  }
}

// 1-second exact-time reminder watchdog + immediate wake check
setInterval(checkDueLocalReminders, 1000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    checkDueLocalReminders();
    if (!isServerConnected && navigator.onLine) {
      wakeUpServerAndInit();
    }
  }
});
window.addEventListener('focus', () => {
  checkDueLocalReminders();
  if (!isServerConnected && navigator.onLine) {
    wakeUpServerAndInit();
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'REMINDER_DUE_FROM_SW' && event.data.reminder) {
      checkDueLocalReminders();
    }
  });
}

// Keep free-tier server awake while user has the app open
setInterval(() => {
  if (document.visibilityState === 'visible' && navigator.onLine) {
    fetch('/api/ping', { cache: 'no-store' }).catch(() => {});
  }
}, 4 * 60 * 1000);

window.addEventListener('online', () => {
  wakeUpServerAndInit();
});

window.addEventListener('offline', () => {
  setStatusBadge('অফলাইন মোড', 'offline');
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

renderInitialMessages();
wakeUpServerAndInit();
