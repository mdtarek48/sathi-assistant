const messagesEl = document.getElementById('messages');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const micBtn = document.getElementById('micBtn');
const reminderCountEl = document.getElementById('reminderCount');
const remindersListEl = document.getElementById('remindersList');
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
const voiceLangSelect = document.getElementById('voiceLangSelect');
const voiceNameSelect = document.getElementById('voiceNameSelect');
const fontFamilySelect = document.getElementById('fontFamilySelect');
const autoSpeakCheck = document.getElementById('autoSpeakCheck');
const ntfyInput = document.getElementById('ntfyInput');
const tgTokenInput = document.getElementById('tgTokenInput');
const tgChatInput = document.getElementById('tgChatInput');

const alarmModal = document.getElementById('alarmModal');
const alarmText = document.getElementById('alarmText');
let activeAlarmReminder = null;
let deferredInstallPrompt = null;
let localTimers = new Map();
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

function playAlarmChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    [0, 0.25, 0.5].forEach((delay, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = idx % 2 === 0 ? 880 : 1046.5;
      gain.gain.setValueAtTime(0.25, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.22);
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
  activeAlarmReminder = reminder;
  const isOnline = navigator.onLine;
  alarmText.textContent = isOnline
    ? reminder.title
    : `তোমার একটা কাজ আছে:\n${reminder.title}`;
  alarmModal.classList.remove('hidden');
  playAlarmChime();

  // Always show task name prominently on mobile/desktop screen
  showMobileNotification(
    'তোমার একটা কাজ আছে! — সাথী',
    reminder.title,
    reminder.id
  );

  if (isOnline) {
    const played = await speakText(`সময় হয়েছে! তোমার নির্ধারিত কাজ: ${reminder.title}`);
    if (played) return;
  }

  // Offline voice announcement
  await fallbackBrowserSpeak('তোমার একটা কাজ আছে');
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

function scheduleLocalTimers() {
  for (const t of localTimers.values()) clearTimeout(t);
  localTimers.clear();
  const now = Date.now();
  for (const r of state.reminders) {
    if (r.status !== 'pending') continue;
    const ms = new Date(r.dueAt).getTime() - now;
    if (ms > 0 && ms < 24 * 60 * 60 * 1000) {
      const id = setTimeout(() => {
        r.status = 'sent';
        saveRemindersCache();
        renderReminders();
        triggerAlarmAlert(r);
        if (navigator.onLine) loadReminders();
      }, ms);
      localTimers.set(r.id, id);
    }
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
      doneBtn.onclick = async () => {
        await fetch(`/api/reminders/${r.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'done' })
        });
        loadReminders();
      };
      actions.appendChild(doneBtn);
    }
    const delBtn = document.createElement('button');
    delBtn.className = 'small-btn';
    delBtn.textContent = '🗑';
    delBtn.title = 'মুছুন';
    delBtn.onclick = async () => {
      await fetch(`/api/reminders/${r.id}`, { method: 'DELETE' });
      loadReminders();
    };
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
    state.reminders = data.reminders || [];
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

  try {
    let data = null;
    const maxAttempts = 3;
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
            await new Promise((r) => setTimeout(r, 2500));
            continue;
          }
          throw new Error(`Server error ${res.status}`);
        }
        data = await res.json();
        break;
      } catch (err) {
        if (attempt < maxAttempts) {
          typingEl.textContent = 'সার্ভারের সাথে সংযোগ হচ্ছে, একটু অপেক্ষা করুন...';
          await new Promise((r) => setTimeout(r, 2500));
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

    const playReply = async () => {
      if (data.audioBase64) {
        const blob = base64ToBlob(data.audioBase64, data.audioMimeType || 'audio/wav');
        await playAudioBlob(blob, speakBtn);
      } else {
        await speakText(data.reply, speakBtn);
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
  await fetch('/api/reminders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, dueAt: new Date(timeVal).toISOString() })
  });
  document.getElementById('manualTitle').value = '';
  loadReminders();
});

// Voice Recognition (single tap + Live Call loop)
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;

function startLiveListening() {
  if (!recognition || !state.liveCallActive || state.liveBusy || state.isListening) return;
  try {
    recognition.lang = state.voiceLang;
    recognition.interimResults = true;
    state.isListening = true;
    setLiveUi('listening', 'শুনছি... কথা বলুন', 'আপনি বাংলায় কথা বলুন, বলা শেষ হলে আমি উত্তর দেব');
    recognition.start();
  } catch {
    state.isListening = false;
  }
}

function stopLiveCall() {
  state.liveCallActive = false;
  state.liveBusy = false;
  state.isListening = false;
  try { recognition?.stop(); } catch {}
  stopCurrentSpeech();
  liveModal.classList.add('hidden');
}

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.maxAlternatives = 1;

  recognition.onresult = (event) => {
    let interim = '';
    let finalText = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const t = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) {
        finalText += t;
      } else {
        interim += t;
      }
    }

    if (state.liveCallActive && (interim || finalText)) {
      liveSubtitle.textContent = finalText || interim;
    }

    if (finalText.trim()) {
      const wasLive = state.liveCallActive;
      state.isListening = false;
      try { recognition.stop(); } catch {}
      sendUserMessage(finalText.trim(), { fromLive: wasLive });
    }
  };

  recognition.onend = () => {
    state.isListening = false;
    micBtn.classList.remove('listening');
    if (state.liveCallActive && !state.liveBusy) {
      setTimeout(() => startLiveListening(), 350);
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
    }
  };

  micBtn.addEventListener('click', () => {
    stopCurrentSpeech();
    if (state.isListening) {
      recognition.stop();
      return;
    }
    recognition.lang = state.voiceLang;
    recognition.interimResults = false;
    state.isListening = true;
    micBtn.classList.add('listening');
    recognition.start();
  });

  liveCallBtn.addEventListener('click', () => {
    // Unlock browser audio context on direct tap so mobile playback works smoothly
    playAlarmChime();
    stopCurrentSpeech();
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
  stopCurrentSpeech();
  state.liveBusy = false;
  if (state.liveCallActive) {
    startLiveListening();
  }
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
    await fetch(`/api/reminders/${activeAlarmReminder.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'done' })
    });
    loadReminders();
  }
});

document.getElementById('snoozeAlarmBtn').addEventListener('click', async () => {
  alarmModal.classList.add('hidden');
  stopCurrentSpeech();
  if (activeAlarmReminder && !String(activeAlarmReminder.id).startsWith('test-')) {
    const snoozeAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    await fetch(`/api/reminders/${activeAlarmReminder.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dueAt: snoozeAt, status: 'pending' })
    });
    loadReminders();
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

async function wakeUpServerAndInit() {
  renderReminders();
  scheduleLocalTimers();

  if (!navigator.onLine) {
    setStatusBadge('অফলাইন মোড', 'offline');
    return;
  }

  for (let attempt = 1; attempt <= 24; attempt++) {
    try {
      await fetchJsonWithTimeout('/api/ping', { cache: 'no-store' }, 5000);
      setStatusBadge('অনলাইন • প্রস্তুত');
      await loadReminders();
      connectSse();
      return;
    } catch {
      setStatusBadge(
        attempt === 1 ? 'সার্ভার চালু হচ্ছে...' : `সার্ভার জেগে উঠছে... (${attempt})`,
        'waking'
      );
      await new Promise((r) => setTimeout(r, 2500));
    }
  }

  setStatusBadge('সার্ভার সাড়া দিচ্ছে না', 'offline');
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
