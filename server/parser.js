const BN_DIGITS = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9'
};

export function normalizeDigits(text) {
  return String(text || '').replace(/[০-৯]/g, (d) => BN_DIGITS[d] ?? d);
}

const BN_HOUR_WORDS = [
  ['বারো', '12'], ['বার', '12'], ['এগারো', '11'], ['এগার', '11'],
  ['দশ', '10'], ['নয়', '9'], ['নয়', '9'], ['আট', '8'],
  ['সাত', '7'], ['ছয়', '6'], ['ছয়', '6'], ['পাঁচ', '5'],
  ['চার', '4'], ['তিন', '3'], ['দুই', '2'], ['দু', '2'], ['এক', '1']
];

const BN_NUMBER_WORDS = [
  ['পঞ্চাশ', '50'], ['পয়তাল্লিশ', '45'], ['পঁয়তাল্লিশ', '45'], ['চল্লিশ', '40'],
  ['পঁয়ত্রিশ', '35'], ['পঁয়ত্রিশ', '35'], ['ত্রিশ', '30'], ['পঁচিশ', '25'],
  ['বিশ', '20'], ['পনেরো', '15'], ['পনের', '15'], ['চৌদ্দ', '14'],
  ['তেরো', '13'], ['তের', '13'], ['বারো', '12'], ['এগারো', '11'],
  ['দশ', '10'], ['নয়', '9'], ['নয়', '9'], ['আট', '8'],
  ['সাত', '7'], ['ছয়', '6'], ['ছয়', '6'], ['পাঁচ', '5'],
  ['চার', '4'], ['তিন', '3'], ['দুই', '2'], ['এক', '1']
];

function normalizeSpokenTime(text) {
  let out = normalizeDigits(text);
  for (const [word, num] of BN_HOUR_WORDS) {
    out = out.replace(new RegExp(`(?<=^|\\s)${word}(?=\\s*(?:টা|টায়|টায়|বাজে))`, 'g'), num);
  }
  for (const [word, num] of BN_NUMBER_WORDS) {
    out = out.replace(new RegExp(`(?<=^|\\s)${word}(?=\\s*(?:মিনিট|ঘ[ণ্টন]্টা|টা|টার|টায়|টায়))`, 'g'), num);
    out = out.replace(new RegExp(`(?<=টা\\s*)${word}(?=\\s*(?:মিনিট|টা|টার|টায়|টায়|$))`, 'g'), num);
  }
  return out;
}

function hasReminderIntent(normalized) {
  const lower = normalized.toLowerCase();
  return /মনে\s*করিয়|মনে\s*করাই|মনে\s*রাখ|রিমাইন্ড|অ্যালার্ম|এলার্ম|ভুলে\s*না|remind|alarm|alert|notify|schedule/i.test(lower);
}

function isListIntent(normalized) {
  const lower = normalized.toLowerCase();
  return /কি\s*কি\s*কাজ|কী\s*কী\s*কাজ|রিমাইন্ডার\s*(দেখা|লিস্ট|তালিকা|আছে)|my\s*reminders|list\s*reminders|show\s*reminders/i.test(lower);
}

function extractRelativeMinutes(normalized) {
  if (/আধা\s*ঘ[ণ্টন]্টা\s*(?:পর|পরে)/.test(normalized)) {
    return 30;
  }
  const hmMatch = normalized.match(/(\d+)\s*(?:ঘ[ণ্টন]্টা|hours?|hrs?)\s*(?:(\d+)\s*(?:মিনিট|minutes?|mins?))?\s*(?:পর|পরে|later|from\s*now)?/i);
  if (hmMatch) {
    const hrs = Number(hmMatch[1] || 0);
    const mins = Number(hmMatch[2] || 0);
    const total = hrs * 60 + mins;
    if (total > 0) return total;
  }
  const mMatch = normalized.match(/(?:in\s*)?(\d+)\s*(?:মিনিট|minutes?|mins?)\s*(?:পর|পরে|later)?/i);
  if (mMatch) {
    const mins = Number(mMatch[1] || 0);
    if (mins > 0) return mins;
  }
  return null;
}

function extractClockTime(normalized, nowDate, tzOffsetMinutes) {
  let dayOffset = 0;
  if (/পরশু|day\s*after\s*tomorrow/i.test(normalized)) {
    dayOffset = 2;
  } else if (/আগামীকাল|কালকে|কাল\b|tomorrow/i.test(normalized)) {
    dayOffset = 1;
  }

  let hour = null;
  let minute = 0;
  let period = null; // 'am' | 'pm'

  if (/সকাল|ভোর/i.test(normalized)) period = 'am';
  else if (/দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|রাতে/i.test(normalized)) period = 'pm';

  // Handle "সাড়ে Xটা" / "সোয়া Xটা" / "পৌনে Xটা"
  const bnFraction = normalized.match(/(সাড়ে|সারে|সোয়া|পৌনে)\s*(\d{1,2})\s*(?:টা|টায়|টায়)/);
  if (bnFraction) {
    const kind = bnFraction[1];
    hour = Number(bnFraction[2]);
    if (kind === 'সাড়ে' || kind === 'সারে') minute = 30;
    else if (kind === 'সোয়া') minute = 15;
    else if (kind === 'পৌনে') {
      hour = hour - 1;
      if (hour <= 0) hour = 12;
      minute = 45;
    }
  }

  // Handle "X:Y am/pm" or "X টা Y মিনিট" or "Xটায়"
  if (hour === null) {
    const enMatch = normalized.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
    if (enMatch) {
      hour = Number(enMatch[1]);
      minute = Number(enMatch[2] || 0);
      period = enMatch[3].toLowerCase();
    }
  }

  if (hour === null) {
    const bnClock = normalized.match(/(\d{1,2})(?::(\d{2}))?\s*(?:টা|টায়|টায়|বাজে)(?:\s*(\d{1,2})\s*(?:মিনিট|টা|টার|টায়|টায়)?)?/);
    if (bnClock) {
      hour = Number(bnClock[1]);
      minute = Number(bnClock[2] || bnClock[3] || 0);
    }
  }

  if (hour === null) {
    const colonClock = normalized.match(/\b(\d{1,2}):(\d{2})\b/);
    if (colonClock) {
      hour = Number(colonClock[1]);
      minute = Number(colonClock[2]);
    }
  }

  if (hour === null || hour > 23 || minute > 59) return null;

  // Work in user's local wall-clock time via tzOffsetMinutes (e.g. +360 for Asia/Dhaka)
  const offsetMs = tzOffsetMinutes * 60 * 1000;
  const localNow = new Date(nowDate.getTime() + offsetMs);

  const buildLocalTarget = (h24, extraDays = dayOffset) => {
    const y = localNow.getUTCFullYear();
    const m = localNow.getUTCMonth();
    const d = localNow.getUTCDate() + extraDays;
    const targetLocalMs = Date.UTC(y, m, d, h24, minute, 0, 0);
    return new Date(targetLocalMs - offsetMs);
  };

  if (period === 'am') {
    let h24 = hour === 12 ? 0 : hour;
    let candidate = buildLocalTarget(h24);
    if (dayOffset === 0 && candidate.getTime() <= nowDate.getTime()) {
      candidate = buildLocalTarget(h24, 1);
    }
    return candidate;
  }

  if (period === 'pm') {
    let h24 = hour < 12 ? hour + 12 : hour;
    // "রাত ১২টা" means midnight (00:00 next night)
    if (/রাত|রাতে/.test(normalized) && hour === 12) h24 = 0;
    let candidate = buildLocalTarget(h24);
    if (dayOffset === 0 && candidate.getTime() <= nowDate.getTime()) {
      candidate = buildLocalTarget(h24, 1);
    }
    return candidate;
  }

  // No AM/PM specified: pick the next upcoming occurrence (AM or PM if hour <= 12)
  if (hour <= 12) {
    const amHour = hour === 12 ? 0 : hour;
    const pmHour = hour === 12 ? 12 : hour + 12;
    const amCandidate = buildLocalTarget(amHour);
    const pmCandidate = buildLocalTarget(pmHour);
    if (dayOffset > 0) return amCandidate;
    if (amCandidate.getTime() > nowDate.getTime()) return amCandidate;
    if (pmCandidate.getTime() > nowDate.getTime()) return pmCandidate;
    return buildLocalTarget(amHour, 1);
  }

  let candidate = buildLocalTarget(hour);
  if (dayOffset === 0 && candidate.getTime() <= nowDate.getTime()) {
    candidate = buildLocalTarget(hour, 1);
  }
  return candidate;
}

function cleanTaskTitle(originalText) {
  let title = normalizeSpokenTime(originalText)
    .replace(/(?:আমাকে|আমায়|আমায়)?\s*(?:একটু|দয়া করে)?\s*মনে\s*করিয়ে\s*(?:দিও|দেন|দাও|দেবে|দিবেন)?/g, '')
    .replace(/(?:একটা|একটি)?\s*রিমাইন্ডার\s*(?:দিয়ে\s*দাও|দাও|দিন|সেট\s*করো|করে\s*দাও)?/g, '')
    .replace(/remind\s*me\s*(?:to|about)?/gi, '')
    .replace(/(?:আজকে|আজ|আগামীকাল|কালকে|কাল|পরশু|tomorrow|today)/gi, '')
    .replace(/(?:ভোর|সকাল|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|রাতে)/g, '')
    .replace(/(?:সাড়ে|সারে|সোয়া|পৌনে)?\s*\d{1,2}(?::\d{2})?\s*(?:টা|টার|টায়|টায়|বাজে|am|pm)(?:\s*\d{1,2}\s*(?:মিনিট|টা|টার|টায়|টায়)?)?/gi, '')
    .replace(/(?:in\s*)?\d+\s*(?:ঘ[ণ্টন]্টা|মিনিট|hours?|hrs?|minutes?|mins?)\s*(?:পর|পরে|later|from\s*now)?/gi, '')
    .replace(/আধা\s*ঘ[ণ্টন]্টা\s*(?:পর|পরে)/g, '')
    .replace(/(?:আচ্ছা\s*তুমি|তুমি|আমার|একটা|একটি|সময়|সময়ে)\s+/g, ' ')
    .replace(/\b(?:at|on|for)\b\s*$/gi, '')
    .replace(/[।,!?\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!title || title.length < 2) {
    return 'গুরুত্বপূর্ণ কাজ';
  }
  return title.replace(/(?:আছে|হবে|করতে হবে)$/g, '').trim() || title;
}

export function formatLocalTime(isoString, tzOffsetMinutes = 360) {
  const dt = new Date(new Date(isoString).getTime() + tzOffsetMinutes * 60 * 1000);
  const h = dt.getUTCHours();
  const m = String(dt.getUTCMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  const day = dt.getUTCDate();
  const month = dt.getUTCMonth() + 1;
  return `${day}/${month}, ${h12}:${m} ${ampm}`;
}

const WEEKDAYS_BN = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];

export function formatLocalDate(isoString, tzOffsetMinutes = 360) {
  const dt = new Date(new Date(isoString).getTime() + tzOffsetMinutes * 60 * 1000);
  const day = dt.getUTCDate();
  const month = dt.getUTCMonth() + 1;
  const year = dt.getUTCFullYear();
  const weekday = WEEKDAYS_BN[dt.getUTCDay()];
  return `${day}/${month}/${year} (${weekday})`;
}

export function fallbackProcessMessage(text, { now = new Date(), tzOffsetMinutes = 360, pendingReminders = [] } = {}) {
  const normalized = normalizeSpokenTime(text).trim();

  if (isListIntent(normalized)) {
    if (pendingReminders.length === 0) {
      return {
        action: 'list_reminders',
        reply: 'এই মুহূর্তে আপনার কোনো পেন্ডিং রিমাইন্ডার সেট করা নেই।'
      };
    }
    const lines = pendingReminders.map((r, i) => `${i + 1}. ${r.title} (${formatLocalTime(r.dueAt, tzOffsetMinutes)})`);
    return {
      action: 'list_reminders',
      reply: `আপনার আসন্ন রিমাইন্ডারগুলো:\n${lines.join('\n')}`
    };
  }

  const relMins = extractRelativeMinutes(normalized);
  const clockDate = relMins ? new Date(now.getTime() + relMins * 60 * 1000) : extractClockTime(normalized, now, tzOffsetMinutes);

  if (clockDate && (hasReminderIntent(normalized) || relMins !== null)) {
    const title = cleanTaskTitle(text);
    const formatted = formatLocalTime(clockDate.toISOString(), tzOffsetMinutes);
    return {
      action: 'create_reminder',
      reminder: {
        title,
        dueAtISO: clockDate.toISOString()
      },
      reply: `ঠিক আছে! "${title}" এর জন্য ${formatted}-এ রিমাইন্ডার সেট করে দিয়েছি। সময় হলেই আপনাকে মনে করিয়ে দেব।`
    };
  }

  // Basic offline Q&A for time/date/identity/greetings
  const lower = normalized.toLowerCase();
  if (/কয়টা\s*বাজে|সময়\s*কত|what\s*time/i.test(lower)) {
    const formatted = formatLocalTime(now.toISOString(), tzOffsetMinutes);
    return {
      action: 'chat',
      reply: `এখন সময় ${formatted}।`
    };
  }

  if (/আজ(?:কের)?\s*(?:কত\s*)?তারিখ|আজ\s*(?:কী|কি)\s*বার|what\s*(?:is\s*the\s*)?date|what\s*day/i.test(lower)) {
    const formattedDate = formatLocalDate(now.toISOString(), tzOffsetMinutes);
    return {
      action: 'chat',
      reply: `আজকের তারিখ ${formattedDate}।`
    };
  }

  if (/তোমার\s*নাম|নাম\s*(?:কী|কি)|তুমি\s*কে|পরিচয়|who\s*are\s*you|what\s*is\s*your\s*name|your\s*name/i.test(lower)) {
    return {
      action: 'chat',
      reply: 'আমার নাম সাথী! আমি আপনার বাংলাভাষী পার্সোনাল অ্যাসিস্ট্যান্ট।'
    };
  }

  if (/তুমি\s*(?:কী|কি).*করতে\s*পারো|কীভাবে\s*সাহায্য|what\s*can\s*you\s*do/i.test(lower)) {
    return {
      action: 'chat',
      reply: 'আমি আপনার কাজের রিমাইন্ডার ও অ্যালার্ম সেট করতে পারি, আজকের তাজা খবর, আবহাওয়া ও ডলারের রেট জানাতে পারি এবং যেকোনো প্রশ্নের উত্তর দিতে পারি।'
    };
  }

  if (/ধন্যবাদ|শুকরিয়া|থ্যাংকস|thanks|thank\s*you/i.test(lower)) {
    return {
      action: 'chat',
      reply: 'স্বাগতম! আর কিছু জানতে বা মনে করিয়ে দিতে চাইলে বলুন।'
    };
  }

  if (/হ্যালো|হাই|সালাম|কেমন আছ|hello|hi\b|how are you/i.test(lower)) {
    return {
      action: 'chat',
      reply: 'হ্যালো! আমি সাথী, ভালো আছি। আমাকে যেকোনো প্রশ্ন করতে পারেন, অথবা বলতে পারেন কখন কোন কাজের কথা মনে করিয়ে দিতে হবে।'
    };
  }

  if (/^(?:হ্যাঁ|জ্বী|জি|ঠিক\s*আছে|ওকে|ok|okay|yes)\s*[!?.।]*$/i.test(lower)) {
    return {
      action: 'chat',
      reply: 'জি, বলুন! আমি শুনছি। কী সাহায্য করতে পারি?'
    };
  }

  return {
    action: 'chat',
    reply: 'যেকোনো প্রশ্নের তাৎক্ষণিক ও স্মার্ট উত্তর পেতে Settings-এ আপনার ফ্রি Google Gemini API Key যোগ করুন। রিমাইন্ডার সেট করতে চাইলে বলুন: "রাত ১০টায় গুরুত্বপূর্ণ কাজ আছে মনে করিয়ে দিও" অথবা "৩০ মিনিট পর মনে করিয়ে দিও"।',
    needsApiKeyHint: true
  };
}
