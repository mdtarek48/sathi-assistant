import { fallbackProcessMessage } from './parser.js';
import { runLiveWebSearch } from './webSearch.js';

let googleSearchBlocked = false;

function formatOffsetISO(now, tzOffsetMinutes) {
  const sign = tzOffsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(tzOffsetMinutes);
  const oh = String(Math.floor(abs / 60)).padStart(2, '0');
  const om = String(abs % 60).padStart(2, '0');
  const local = new Date(now.getTime() + tzOffsetMinutes * 60 * 1000);
  const iso = local.toISOString().replace('Z', '');
  return `${iso}${sign}${oh}:${om}`;
}

async function callGeminiModel(model, apiKey, payload, timeoutMs = 20000) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

function formatWebFallbackReply(web, apiKeyInvalid = false) {
  if (!web?.searched || !web?.results?.length) return null;
  const intent = web.intent || {};
  if (!intent.isNews && !intent.isWeather && !intent.isCurrency && !intent.isWiki) {
    return null;
  }
  const filtered = (intent.isWiki && !intent.isNews && !intent.isWeather && !intent.isCurrency)
    ? web.results.filter((r) => /wikipedia/i.test(r.source) || /web search/i.test(r.source))
    : web.results;
  if (!filtered.length) return null;

  const lines = filtered.slice(0, 5).map((r, i) => {
    const snippet = r.snippet ? ` — ${r.snippet.slice(0, 180)}` : '';
    return `${i + 1}. **${r.title}** (${r.source})${snippet}`;
  });
  const header = 'লাইভ সূত্র থেকে পাওয়া সর্বশেষ তথ্য:';
  const note = apiKeyInvalid
    ? '\n\n⚠️ নোট: আপনার Gemini API Key-টি কাজ করছে না (অবৈধ বা মেয়াদোত্তীর্ণ)। পূর্ণাঙ্গ AI উত্তরের জন্য ⚙️ সেটিংস থেকে নতুন ফ্রি Gemini API Key দিন।'
    : '';
  return `${header}\n\n${lines.join('\n')}${note}`;
}

function parseAssistantOutput(rawText) {
  const text = String(rawText || '').trim();
  const actionMatch = text.match(/<ACTION>\s*([\s\S]*?)\s*(?:<\/ACTION>|$)/i);
  let reply = text.replace(/<ACTION>[\s\S]*?(?:<\/ACTION>|$)/gi, '').trim();
  let actionData = { action: 'chat', reminder: null, cancelQuery: null, note: null, noteQuery: null };

  if (actionMatch) {
    try {
      const cleanedJson = actionMatch[1]
        .replace(/^```(?:json)?/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(cleanedJson);
      actionData = {
        action: parsed.action || 'chat',
        reminder: parsed.reminder || null,
        cancelQuery: parsed.cancelQuery || null,
        note: parsed.note || null,
        noteQuery: parsed.noteQuery || null
      };
    } catch {
      // keep default chat action if tag JSON was malformed
    }
  } else if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text);
      if (parsed.reply) {
        reply = parsed.reply;
        actionData = {
          action: parsed.action || 'chat',
          reminder: parsed.reminder || null,
          cancelQuery: parsed.cancelQuery || null,
          note: parsed.note || null,
          noteQuery: parsed.noteQuery || null
        };
      }
    } catch {
      // treat as plain text
    }
  }

  return {
    reply: reply || 'জি, বলুন! আমি শুনছি।',
    ...actionData
  };
}

function pcm16ToWav(pcmBuffer, sampleRate = 24000, channels = 1) {
  const bitsPerSample = 16;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function cleanTextForSpeech(text) {
  return String(text || '')
    .replace(/[*_`#>~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000);
}

export async function synthesizeFemaleVoice({ text, apiKey, voiceName = 'Leda' }) {
  const clean = cleanTextForSpeech(text);
  if (!clean || !apiKey || !apiKey.trim()) {
    return null;
  }

  const fixedVoice = voiceName === 'Leda' ? 'Leda' : 'Leda';

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: clean
          }
        ]
      }
    ],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: fixedVoice }
        }
      }
    }
  };

  const ttsAttempts = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];
  for (const model of ttsAttempts) {
    try {
      const res = await callGeminiModel(model, apiKey.trim(), payload, 10000);
      if (!res.ok) continue;
      const data = await res.json();
      const inline = data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
      if (!inline?.data) continue;

      const audioBuf = Buffer.from(inline.data, 'base64');
      const mime = String(inline.mimeType || '').toLowerCase();
      if (mime.includes('wav')) {
        return { buffer: audioBuf, mimeType: 'audio/wav', model, voice: fixedVoice };
      }
      const rateMatch = mime.match(/rate=(\d+)/);
      const rate = rateMatch ? Number(rateMatch[1]) : 24000;
      return {
        buffer: pcm16ToWav(audioBuf, rate, 1),
        mimeType: 'audio/wav',
        model,
        voice: fixedVoice
      };
    } catch {
      // retry next attempt
    }
  }
  return null;
}

export async function processAssistantMessage({
  text,
  history = [],
  apiKey,
  tzOffsetMinutes = 360,
  pendingReminders = [],
  notes = [],
  liveMode = false,
  now = new Date()
}) {
  if (!apiKey || !apiKey.trim()) {
    return {
      ...fallbackProcessMessage(text, { now, tzOffsetMinutes, pendingReminders }),
      provider: 'local-fallback'
    };
  }

  const localNowISO = formatOffsetISO(now, tzOffsetMinutes);
  const pendingSummary = pendingReminders.length
    ? pendingReminders.map((r) => `- [${r.id}] "${r.title}" due at ${r.dueAt}`).join('\n')
    : '(none)';

  const notesSummary = notes.length
    ? notes.map((n) => {
        const kind = n.type === 'receivable'
          ? `আমি পাবো — বর্তমান ব্যালান্স: ${n.amount} টাকা`
          : n.type === 'payable'
            ? `আমার কাছে পাবে — বর্তমান ব্যালান্স: ${n.amount} টাকা`
            : 'সাধারণ নোট';
        const status = n.settled ? ' [হিসাব সমান/পরিশোধিত]' : '';
        const body = n.content ? ` | বিবরণ: ${n.content}` : '';
        const recentEntries = Array.isArray(n.entries) && n.entries.length
          ? ` | সাম্প্রতিক লেনদেন: ${n.entries.slice(-3).map((e) => `${e.op === 'sub' ? '-' : '+'}${e.amount}${e.note ? `(${e.note})` : ''}`).join(', ')}`
          : '';
        return `- [${n.id}] "${n.title}" (${kind}${status})${body}${recentEntries}`;
      }).join('\n')
    : '(কোনো নোট নেই)';

  const deterministicFallback = fallbackProcessMessage(text, { now, tzOffsetMinutes, pendingReminders });
  const verifiedReminderHint = deterministicFallback.action === 'create_reminder' && deterministicFallback.reminder?.dueAtISO
    ? `সঠিক নির্ধারিত রিমাইন্ডার সময় (নির্ভুল হিসাব): ${formatOffsetISO(new Date(deterministicFallback.reminder.dueAtISO), tzOffsetMinutes)} (কাজ: "${deterministicFallback.reminder.title}") — রিমাইন্ডার সেট করলে অবশ্যই এই exact dueAtISO ব্যবহার করবে।`
    : '';

  const web = await runLiveWebSearch(text);
  const useGoogleSearch = Boolean(
    process.env.ENABLE_GEMINI_GOOGLE_SEARCH === 'true' && !web.searched && !googleSearchBlocked && web.intent?.needsSearch
  );
  const webContext = web.searched
    ? [
        'লাইভ ওয়েব ও নিউজ ফিড ফলাফল (এই মুহূর্তে ইন্টারনেট থেকে সংগৃহীত):',
        ...web.results.map(
          (r, i) => `[${i + 1}] (${r.source}) ${r.title}${r.snippet ? `\n${r.snippet}` : ''}`
        )
      ].join('\n\n')
    : '(কোনো অতিরিক্ত লাইভ ফিড ফলাফল পাওয়া যায়নি)';

  const systemInstruction = [
    'তুমি "সাথী" — ১৮ বছর বয়সী একজন বুদ্ধিমান, সৎ, মিষ্টি ও বিশ্বস্ত বাংলাভাষী মেয়ে পার্সোনাল অ্যাসিস্ট্যান্ট।',
    'তুমি সবসময় পরিষ্কার, প্রাকৃতিক ও শুদ্ধ বাংলায় কথা বলবে (ব্যবহারকারী ইংরেজিতে চাইলে কেবল তখনই ইংরেজি দেবে)।',
    `বর্তমান স্থানীয় তারিখ ও সময়: ${localNowISO} (UTC offset: ${tzOffsetMinutes} minutes).`,
    ...(verifiedReminderHint ? [verifiedReminderHint] : []),
    `আসন্ন রিমাইন্ডার তালিকা:\n${pendingSummary}`,
    `বর্তমান নোট ও লেনদেন হিসাব তালিকা:\n${notesSummary}`,
    '',
    webContext,
    '',
    'তথ্য ও উত্তরের কঠোর নির্ভুলতা নিয়ম (Zero Hallucination):',
    '1. সাম্প্রতিক খবর, আজকের ঘটনা, খেলার স্কোর, সোনা/শেয়ার/বাজারদর, ডলার রেট, আবহাওয়া, পদবি/ক্ষমতা বা পরিসংখ্যানের মতো পরিবর্তনশীল তথ্যের ক্ষেত্রে **শুধুমাত্র** উপরের লাইভ ফিড অথবা তোমার Google Search টুল থেকে পাওয়া যাচাইকৃত তথ্যের ভিত্তিতেই উত্তর দেবে।',
    '2. কখনোই নিজের অনুমান থেকে তারিখ, সংখ্যা, স্কোর, দাম বা খবরের শিরোনাম বানাবে না। পুরনো খবরকে কখনো "আজকের খবর" বলে চালাবে না — প্রতিটি খবরের পাশে সূত্র ও সময় (যেমন: কত ঘণ্টা আগে বা তারিখ) উল্লেখ করবে।',
    '3. ব্যবহারকারী যখন "আজকের খবর", "তাজা খবর" বা "খবর" জানতে চাইবে: প্রথমে দ্রুত মূল শিরোনামগুলো পয়েন্ট আকারে গুছিয়ে দেবে, প্রতিটি খবরের মূল তথ্য ও সূত্র সংক্ষেপে পরিষ্কারভাবে বলবে।',
    '4. যদি সার্চ বা Google Search টুলে কোনো নির্দিষ্ট তথ্য পাওয়া না যায়, তবে কখনোই ভুল বা আন্দাজে উত্তর দেবে না — বিনয়ের সাথে স্পষ্টভাবে বলবে যে এই মুহূর্তে নির্ভরযোগ্য ও হালনাগাদ তথ্যটি পাওয়া যায়নি।',
    '5. ব্যবহারকারী যখন কোনো বিষয়ে বিস্তারিত জানতে চাইবে (যেমন "বিস্তারিত বলো", "ভালো করে বুঝিয়ে দাও", "তালিকা দাও", "কীভাবে", "কেন") — তখন সুন্দর পয়েন্ট, ধাপ বা তালিকা আকারে পূর্ণাঙ্গ ও বিস্তারিত উত্তর দেবে।',
    liveMode
      ? '6. এখন ব্যবহারকারী লাইভ ভয়েস কলে আছে: তাই উত্তর যেন স্বাভাবিক ও স্পষ্ট হয় (সাধারণ কথা ২-৪ বাক্যে বলবে, তবে বিস্তারিত চাইলে সম্পূর্ণ বলবে)।'
      : '6. সাধারণ প্রশ্নে দ্রুত, স্পষ্ট ও গুছিয়ে উত্তর দেবে; আর ব্যাখ্যা বা বিস্তারিত চাইলে পরিপূর্ণ বিস্তারিত লিখবে।',
    '',
    'রিমাইন্ডার অ্যাকশন নিয়ম:',
    '- যদি ব্যবহারকারী কোনো সময়ে বা কিছুক্ষণ পর রিমাইন্ডার সেট করতে বলে (যেমন "রাত ১০টায় কাজ আছে মনে করিয়ে দিও", "৩০ মিনিট পর ওষুধ খাব"), তাহলে বাংলায় সুন্দর কনফার্মেশন মেসেজ লিখে সবশেষে ঠিক এই ফরম্যাটে ট্যাগ যোগ করবে:',
    '  <ACTION>{"action":"create_reminder","reminder":{"title":"কাজের সংক্ষিপ্ত নাম","dueAtISO":"ISO-8601-with-offset"}}</ACTION>',
    '- যদি রিমাইন্ডারের তালিকা দেখতে চায়, তাহলে তালিকা লিখে শেষে যোগ করবে: <ACTION>{"action":"list_reminders"}</ACTION>',
    '- যদি কোনো রিমাইন্ডার বাতিল করতে বলে, তাহলে বাংলায় জানিয়ে শেষে যোগ করবে: <ACTION>{"action":"cancel_reminder","cancelQuery":"কাজের কীওয়ার্ড"}</ACTION>',
    '',
    'নোট ও টাকার হিসাব (Note ট্যাব) অ্যাকশন নিয়ম:',
    '- নতুন নোট বা পাওনা/দেনার হিসাব যোগ করতে চাইলে (যখন ওই নামে নোট তালিকায় আগে থেকে নেই):',
    '  <ACTION>{"action":"create_note","note":{"title":"ব্যক্তি বা কাজের আলাদা নাম","type":"general|receivable|payable","amount":0,"content":"বিবরণ"}}</ACTION>',
    '  (আমি কারো কাছে টাকা পাবো = "receivable", কেউ আমার কাছে পাবে = "payable", সাধারণ নোট = "general" ও amount: 0)',
    '- আগের কোনো নোট বা হিসাব আপডেট করতে চাইলে (যেমন: টাকা যোগ/বিয়োগ করা, পরিমাণ বদলানো, বিবরণ যোগ করা, অথবা টাকা পরিশোধ/শোধ হওয়া):',
    '  <ACTION>{"action":"update_note","noteQuery":"আগের নোটের নাম বা id","note":{"deltaAmount":200,"entryNote":"লেনদেনের সংক্ষিপ্ত কারণ","settled":false}}</ACTION>',
    '  (হিসাবে টাকা যোগ করতে চাইলে deltaAmount ধনাত্মক যেমন 200, বিয়োগ করতে চাইলে deltaAmount ঋণাত্মক যেমন -200 দেবে এবং entryNote-এ কারণ লিখবে — ব্যালান্স স্বয়ংক্রিয়ভাবে যোগ/বিয়োগ হয়ে যাবে। সাধারণ নোটে কিছু যোগ করতে appendContent দেবে, বা নতুন নাম/বিবরণে title/content দেবে।)',
    '- কোনো নোট মুছে ফেলতে বললে:',
    '  <ACTION>{"action":"delete_note","noteQuery":"নোটের নাম বা id"}</ACTION>',
    '- নোট বা কার কাছে কত পাওনা/দেনা আছে জানতে চাইলে উপরের নোট তালিকা থেকে সঠিক হিসাব বলে শেষে যোগ করবে: <ACTION>{"action":"list_notes"}</ACTION>',
    '- সাধারণ প্রশ্নোত্তর বা চ্যাটে কোনো <ACTION> ট্যাগ দেওয়ার দরকার নেই — সরাসরি পরিপূর্ণ বাংলা উত্তর লিখবে।',
    '- গুরুত্বপূর্ণ: রিমাইন্ডার সেট/বাতিল বা নোট তৈরি/আপডেট/ক্লোজ/মুছতে বললে উত্তরের শেষে অবশ্যই সঠিক <ACTION>{...}</ACTION> ট্যাগ যোগ করবে, না হলে কাজটি ডাটাবেজে সেভ হবে না।'
  ].join('\n');

  const recentHistory = Array.isArray(history) ? history.slice(-10) : [];
  const contents = [
    ...recentHistory.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(m.text || '') }]
    })),
    {
      role: 'user',
      parts: [{ text: String(text || '') }]
    }
  ];

  const basePayload = {
    system_instruction: {
      parts: [{ text: systemInstruction }]
    },
    contents,
    generationConfig: {
      temperature: 0.15,
      maxOutputTokens: 1536
    }
  };
  const minimalThinkingPayload = {
    ...basePayload,
    generationConfig: {
      ...basePayload.generationConfig,
      thinkingConfig: { thinkingLevel: 'minimal' }
    }
  };
  const payload = useGoogleSearch
    ? { ...minimalThinkingPayload, tools: [{ google_search: {} }] }
    : minimalThinkingPayload;

  try {
    const isQuickAction = deterministicFallback.action === 'create_reminder' || deterministicFallback.action === 'list_reminders';
    // Prioritize verified fast models (for live voice calls or deterministic actions, lead with fastest lite model)
    const models = (liveMode || isQuickAction)
      ? ['gemini-3.5-flash-lite', 'gemini-3-flash-preview', 'gemini-3.6-flash', 'gemini-flash-latest']
      : ['gemini-3-flash-preview', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-flash-latest'];
    const modelTimeout = isQuickAction ? 6000 : 11000;
    let res = null;
    for (const model of models) {
      try {
        const supportsMinimalThinking = model.startsWith('gemini-3-flash');
        const preferredPayload = useGoogleSearch && !googleSearchBlocked
          ? (supportsMinimalThinking ? payload : { ...basePayload, tools: [{ google_search: {} }] })
          : (supportsMinimalThinking ? minimalThinkingPayload : basePayload);

        res = await callGeminiModel(model, apiKey.trim(), preferredPayload, modelTimeout);
        // Retry without tools / thinkingConfig if rejected (400/429)
        if ((res.status === 400 || res.status === 429) && preferredPayload !== basePayload) {
          if (res.status === 429 && useGoogleSearch) googleSearchBlocked = true;
          res = await callGeminiModel(model, apiKey.trim(), basePayload, 10000);
        }
        if (res.ok) break;
        if (res.status !== 404 && res.status !== 503 && res.status !== 429) break;
        await new Promise((r) => setTimeout(r, 200));
      } catch {
        // timeout/network -> try next model
      }
    }

    if (!res || !res.ok) {
      const errText = res ? await res.text() : 'Timeout';
      const isInvalidKey = res?.status === 401 || res?.status === 403 || /api key not valid/i.test(errText);
      const fallback = fallbackProcessMessage(text, { now, tzOffsetMinutes, pendingReminders });
      if (!fallback.needsApiKeyHint) {
        return {
          ...fallback,
          provider: 'local-fallback',
          aiError: `Gemini API error (${res?.status || 'timeout'}): ${errText.slice(0, 200)}`
        };
      }
      const webReply = formatWebFallbackReply(web, isInvalidKey);
      if (webReply) {
        return {
          action: 'chat',
          reply: webReply,
          provider: 'local-fallback',
          webSearched: true,
          sources: web.results.slice(0, 4).map((s) => ({ source: s.source, title: s.title, url: s.url })),
          aiError: `Gemini API error (${res?.status || 'timeout'}): ${errText.slice(0, 200)}`
        };
      }
      return {
        action: 'chat',
        reply: isInvalidKey
          ? 'আপনার Gemini API Key-টি সঠিক নয় বা মেয়াদ শেষ হয়েছে। অনুগ্রহ করে Google AI Studio থেকে একটি ফ্রি API Key নিয়ে উপরে ⚙️ সেটিংস-এ সেভ করুন।'
          : 'দুঃখিত, নেটওয়ার্ক বা সার্ভারের চাপে উত্তরটি আনতে একটু সমস্যা হয়েছে। অনুগ্রহ করে আরেকবার জিজ্ঞেস করো।',
        provider: 'local-fallback',
        aiError: `Gemini API error (${res?.status || 'timeout'}): ${errText.slice(0, 200)}`
      };
    }

    const data = await res.json();
    const candidate = data?.candidates?.[0];
    const rawText = candidate?.content?.parts?.map((p) => p.text || '').join('') || '';
    if (!rawText.trim()) {
      throw new Error('Empty Gemini response');
    }

    const groundingChunks = candidate?.groundingMetadata?.groundingChunks || [];
    const groundingSources = groundingChunks
      .filter((c) => c?.web?.uri)
      .map((c) => ({
        source: 'Google Search',
        title: c.web.title || c.web.uri,
        url: c.web.uri
      }));

    const mergedSources = [];
    const seenUrls = new Set();
    for (const s of [...web.results, ...groundingSources]) {
      if (!s?.title && !s?.url) continue;
      const key = s.url || s.title;
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      mergedSources.push({ source: s.source, title: s.title, url: s.url });
      if (mergedSources.length >= 4) break;
    }

    const parsed = parseAssistantOutput(rawText);
    // Guarantee exact deterministic reminder creation & time even if Gemini omits <ACTION> or miscalculates time
    if (deterministicFallback.action === 'create_reminder' && deterministicFallback.reminder?.dueAtISO) {
      if (parsed.action !== 'create_reminder') {
        parsed.action = 'create_reminder';
        parsed.reminder = deterministicFallback.reminder;
      } else {
        parsed.reminder = {
          ...(parsed.reminder || {}),
          title: parsed.reminder?.title || deterministicFallback.reminder.title,
          dueAtISO: deterministicFallback.reminder.dueAtISO
        };
      }
    }

    return {
      action: parsed.action || 'chat',
      reply: parsed.reply,
      reminder: parsed.reminder || null,
      cancelQuery: parsed.cancelQuery || null,
      note: parsed.note || null,
      noteQuery: parsed.noteQuery || null,
      provider: 'gemini',
      webSearched: Boolean(web.searched || groundingSources.length > 0),
      sources: mergedSources
    };
  } catch (err) {
    const fallback = fallbackProcessMessage(text, { now, tzOffsetMinutes, pendingReminders });
    if (fallback.needsApiKeyHint) {
      return {
        action: 'chat',
        reply: 'দুঃখিত, একটু টেকনিক্যাল সমস্যা হয়েছে। কথাটা আবার বলবে?',
        provider: 'local-fallback',
        aiError: err.message
      };
    }
    return {
      ...fallback,
      provider: 'local-fallback',
      aiError: err.message
    };
  }
}
