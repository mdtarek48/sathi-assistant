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

  const ttsAttempts = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];
  for (const model of ttsAttempts) {
    try {
      const res = await callGeminiModel(model, apiKey.trim(), payload, 15000);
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
  const webContext = web.searched
    ? [
        'লাইভ ওয়েব সার্চ ফলাফল (এই মুহূর্তে ইন্টারনেট থেকে সংগৃহীত):',
        ...web.results.map(
          (r, i) => `[${i + 1}] (${r.source}) ${r.title}\n${r.snippet}`
        )
      ].join('\n\n')
    : '(কোনো লাইভ ওয়েব সার্চ ফলাফল পাওয়া যায়নি)';

  const systemInstruction = [
    'তুমি "সাথী" — ১৮ বছর বয়সী একজন বুদ্ধিমান, সৎ, মিষ্টি ও বিশ্বস্ত বাংলাভাষী মেয়ে পার্সোনাল অ্যাসিস্ট্যান্ট।',
    'তুমি সবসময় পরিষ্কার, প্রাকৃতিক ও শুদ্ধ বাংলায় কথা বলবে (ব্যবহারকারী ইংরেজিতে চাইলে কেবল তখনই ইংরেজি দেবে)।',
    `বর্তমান স্থানীয় তারিখ ও সময়: ${localNowISO} (UTC offset: ${tzOffsetMinutes} minutes).`,
    `আসন্ন রিমাইন্ডার তালিকা:\n${pendingSummary}`,
    '',
    webContext,
    '',
    'তথ্য ও উত্তরের কঠোর নিয়ম:',
    '1. উপরে লাইভ ওয়েব সার্চ ফলাফল দেওয়া থাকলে অবশ্যই সেগুলো ভালোভাবে যাচাই করে সেই প্রকৃত তথ্যের ভিত্তিতে নির্ভুল ও বিস্তারিত উত্তর দেবে।',
    '2. লাইভ তথ্যে (যেমন আবহাওয়া, ডলার/মুদ্রার রেট, সাম্প্রতিক সংবাদ, সংখ্যা) সার্চের সঠিক তথ্য ব্যবহার করবে এবং কখনোই নিজের থেকে সংখ্যা বানিয়ে ভুল তথ্য দেবে না।',
    '3. সার্চ ফলাফলে যদি উত্তর না থাকে তবে তোমার যাচাইকৃত জ্ঞান ব্যবহার করবে; আর একেবারেই নিশ্চিত না হলে সৎভাবে জানাবে যে সঠিক তথ্যটি এখন পাওয়া যায়নি।',
    '4. ব্যবহারকারী যখন কোনো বিষয়ে বিস্তারিত জানতে চাইবে (যেমন "বিস্তারিত বলো", "ভালো করে বুঝিয়ে দাও", "তালিকা দাও", "কীভাবে", "কেন") — তখন কখনো উত্তর সংক্ষিপ্ত করবে না! সুন্দর পয়েন্ট, ধাপ বা তালিকা আকারে পূর্ণাঙ্গ ও বিস্তারিত উত্তর দেবে।',
    liveMode
      ? '5. এখন ব্যবহারকারী লাইভ ভয়েস কলে আছে: তাই উত্তর যেন স্বাভাবিক ও স্পষ্ট হয় (সাধারণ কথা ২-৪ বাক্যে বলবে, তবে বিস্তারিত চাইলে সম্পূর্ণ বলবে)।'
      : '5. সাধারণ প্রশ্নে স্পষ্ট ও গুছিয়ে উত্তর দেবে; আর ব্যাখ্যা বা বিস্তারিত চাইলে পরিপূর্ণ বিস্তারিত লিখবে।',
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

  const payload = {
    system_instruction: {
      parts: [{ text: systemInstruction }]
    },
    contents,
    generationConfig: {
      temperature: 0.25,
      maxOutputTokens: 2048
    }
  };

  try {
    // Full Gemini 3 Flash first for high factual accuracy & detailed Bengali answers
    const models = [
      'gemini-3-flash-preview',
      'gemini-3.5-flash-lite',
      'gemini-flash-lite-latest',
      'gemini-3.1-flash-lite'
    ];
    let res = null;
    for (const model of models) {
      try {
        res = await callGeminiModel(model, apiKey.trim(), payload, 20000);
        if (res.ok) break;
        if (res.status !== 404 && res.status !== 503 && res.status !== 429) break;
        await new Promise((r) => setTimeout(r, 300));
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
    const rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    if (!rawText.trim()) {
      throw new Error('Empty Gemini response');
    }

    const parsed = parseAssistantOutput(rawText);
    return {
      action: parsed.action || 'chat',
      reply: parsed.reply,
      reminder: parsed.reminder || null,
      cancelQuery: parsed.cancelQuery || null,
      provider: 'gemini',
      webSearched: web.searched,
      sources: web.results.slice(0, 3).map((s) => ({ source: s.source, title: s.title, url: s.url }))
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
