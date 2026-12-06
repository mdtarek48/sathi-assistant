import { fallbackProcessMessage } from './parser.js';
import { runLiveWebSearch } from './webSearch.js';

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

function parseAssistantOutput(rawText) {
  const text = String(rawText || '').trim();
  const actionMatch = text.match(/<ACTION>\s*([\s\S]*?)\s*<\/ACTION>/i);
  let reply = text.replace(/<ACTION>[\s\S]*?<\/ACTION>/gi, '').trim();
  let actionData = { action: 'chat', reminder: null, cancelQuery: null };

  if (actionMatch) {
    try {
      const parsed = JSON.parse(actionMatch[1]);
      actionData = {
        action: parsed.action || 'chat',
        reminder: parsed.reminder || null,
        cancelQuery: parsed.cancelQuery || null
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
          cancelQuery: parsed.cancelQuery || null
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
            text: `Speak in the exact same sweet, soft, gentle, youthful 18-year-old Bangladeshi girl's voice with clear natural Bengali pronunciation. Read only this text:\n${clean}`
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

  const ttsAttempts = ['gemini-3.8-flash-lite-tts', 'gemini-2.5-flash-preview-tts', 'gemini-3.8-flash-tts'];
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

  const web = await runLiveWebSearch(text);
  const useGoogleSearch = web.intent ? web.intent.needsSearch : true;
  const webContext = web.searched
    ? [
        'লাইভ ওয়েব ও নিউজ ফিড ফলাফল (এই মুহূর্তে ইন্টারনেট থেকে সংগৃহীত):',
        ...web.results.map(
          (r, i) => `[${i + 1}] (${r.source}) ${r.title}${r.snippet ? `\n${r.snippet}` : ''}`
        )
      ].join('\n\n')
    : '(লাইভ RSS/API ফিডে সরাসরি ফলাফল কম পাওয়া গেছে — প্রয়োজনে Google Search টুল ব্যবহার করে যাচাই করো)';

  const systemInstruction = [
    'তুমি "সাথী" — ১৮ বছর বয়সী একজন বুদ্ধিমান, সৎ, মিষ্টি ও বিশ্বস্ত বাংলাভাষী মেয়ে পার্সোনাল অ্যাসিস্ট্যান্ট।',
    'তুমি সবসময় পরিষ্কার, প্রাকৃতিক ও শুদ্ধ বাংলায় কথা বলবে (ব্যবহারকারী ইংরেজিতে চাইলে কেবল তখনই ইংরেজি দেবে)।',
    `বর্তমান স্থানীয় তারিখ ও সময়: ${localNowISO} (UTC offset: ${tzOffsetMinutes} minutes).`,
    `আসন্ন রিমাইন্ডার তালিকা:\n${pendingSummary}`,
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
    '- সাধারণ প্রশ্নোত্তর বা চ্যাটে কোনো <ACTION> ট্যাগ দেওয়ার দরকার নেই — সরাসরি পরিপূর্ণ বাংলা উত্তর লিখবে।'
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
      maxOutputTokens: 2048
    }
  };
  const payload = useGoogleSearch
    ? { ...basePayload, tools: [{ google_search: {} }] }
    : basePayload;

  try {
    // Prioritize accurate models with Google Search grounding + fast fallbacks
    const models = [
      'gemini-3-flash-preview',
      'gemini-2.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-flash-latest'
    ];
    let res = null;
    for (const model of models) {
      try {
        res = await callGeminiModel(model, apiKey.trim(), payload, 14000);
        // If a fallback model rejects google_search tool with 400, retry without tools
        if (res.status === 400 && useGoogleSearch) {
          res = await callGeminiModel(model, apiKey.trim(), basePayload, 12000);
        }
        if (res.ok) break;
        if (res.status !== 404 && res.status !== 503 && res.status !== 429) break;
        await new Promise((r) => setTimeout(r, 250));
      } catch {
        // timeout/network -> try next model
      }
    }

    if (!res || !res.ok) {
      const errText = res ? await res.text() : 'Timeout';
      const fallback = fallbackProcessMessage(text, { now, tzOffsetMinutes, pendingReminders });
      if (fallback.needsApiKeyHint) {
        return {
          action: 'chat',
          reply: 'দুঃখিত, নেটওয়ার্ক বা সার্ভারের চাপে উত্তরটি আনতে একটু সমস্যা হয়েছে। অনুগ্রহ করে আরেকবার জিজ্ঞেস করো।',
          provider: 'local-fallback',
          aiError: `Gemini API error (${res?.status || 'timeout'}): ${errText.slice(0, 200)}`
        };
      }
      return {
        ...fallback,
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
    return {
      action: parsed.action || 'chat',
      reply: parsed.reply,
      reminder: parsed.reminder || null,
      cancelQuery: parsed.cancelQuery || null,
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
