import { fallbackProcessMessage } from './parser.js';

function formatOffsetISO(now, tzOffsetMinutes) {
  const sign = tzOffsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(tzOffsetMinutes);
  const oh = String(Math.floor(abs / 60)).padStart(2, '0');
  const om = String(abs % 60).padStart(2, '0');
  const local = new Date(now.getTime() + tzOffsetMinutes * 60 * 1000);
  const iso = local.toISOString().replace('Z', '');
  return `${iso}${sign}${oh}:${om}`;
}

async function callGeminiModel(model, apiKey, payload, timeoutMs = 10000) {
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

function parseJsonResponse(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // Recover gracefully if model returned plain text or unescaped newlines
    const replyMatch = cleaned.match(/"reply"\s*:\s*"([\s\S]*?)"\s*(?:,|\})/);
    if (replyMatch) {
      return { action: 'chat', reply: replyMatch[1].replace(/\\n/g, '\n') };
    }
    return { action: 'chat', reply: cleaned };
  }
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
    .slice(0, 900);
}

export async function synthesizeFemaleVoice({ text, apiKey, voiceName = 'Leda' }) {
  const clean = cleanTextForSpeech(text);
  if (!clean || !apiKey || !apiKey.trim()) {
    return null;
  }

  // Always keep a single consistent 18-year-old girl voice ('Leda')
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

  // Use the fastest consistent TTS model first; retry once on same model before fallback
  const ttsAttempts = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];
  for (const model of ttsAttempts) {
    try {
      const res = await callGeminiModel(model, apiKey.trim(), payload, 12000);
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

  const systemInstruction = [
    'তুমি "সাথী" — ১৮ বছর বয়সী একজন মিষ্টি, প্রাণবন্ত, বুদ্ধিমান ও আন্তরিক বাংলাভাষী মেয়ে পার্সোনাল অ্যাসিস্ট্যান্ট।',
    'তুমি সবসময় সহজ, সুন্দর ও স্বাভাবিক বাংলায় কথা বলবে (ব্যবহারকারী স্পষ্টভাবে ইংরেজি না চাইলে সব উত্তর বাংলায় দেবে)।',
    `বর্তমান স্থানীয় সময়: ${localNowISO} (UTC offset: ${tzOffsetMinutes} minutes).`,
    `আসন্ন রিমাইন্ডার:\n${pendingSummary}`,
    'নির্দেশনা:',
    '1. যেকোনো প্রশ্নে সাথে সাথে, নির্ভুল ও মিষ্টি ভঙ্গিতে বাংলায় উত্তর দাও (action="chat")। উত্তর হবে স্পষ্ট ও কথা বলার উপযোগী (সাধারণত ১-৩ সুন্দর বাক্য; বিস্তারিত চাইলে তবেই বড় করবে)।',
    '2. কোনো কাজের কথা মনে করিয়ে দিতে বললে action="create_reminder" সেট করো, সঠিক ভবিষ্যৎ ISO-8601 সময় (টাইমজোন অফসেটসহ) reminder.dueAtISO-তে দাও, কাজের নাম reminder.title-এ রাখো এবং বাংলায় নিশ্চিত করো।',
    '3. রিমাইন্ডার দেখতে চাইলে action="list_reminders", বাতিল করতে বললে action="cancel_reminder" + cancelQuery দাও।',
    '4. শুধু বৈধ JSON উত্তর দাও:',
    '{"action":"chat|create_reminder|list_reminders|cancel_reminder","reply":"string","reminder":{"title":"string","dueAtISO":"string"}|null,"cancelQuery":"string"|null}'
  ].join('\n');

  const recentHistory = Array.isArray(history) ? history.slice(-8) : [];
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
      responseMimeType: 'application/json',
      temperature: 0.5
    }
  };

  try {
    // Fastest reliable models first (~1s response time)
    const models = [
      'gemini-flash-lite-latest',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-3.7-flash',
      'gemini-3.8-flash'
    ];
    let res = null;
    for (const model of models) {
      try {
        res = await callGeminiModel(model, apiKey.trim(), payload, 12000);
        if (res.ok) break;
        if (res.status !== 404 && res.status !== 503 && res.status !== 429) break;
        await new Promise((r) => setTimeout(r, 350));
      } catch {
        // timeout/network -> try next fast model
      }
    }

    if (!res || !res.ok) {
      const errText = res ? await res.text() : 'Timeout';
      const fallback = fallbackProcessMessage(text, { now, tzOffsetMinutes, pendingReminders });
      if (fallback.needsApiKeyHint) {
        return {
          action: 'chat',
          reply: 'দুঃখিত, এই মুহূর্তে নেটওয়ার্ক বা সার্ভারের চাপে উত্তরটি আনতে একটু সমস্যা হয়েছে। দয়া করে আবার বলো তো!',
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
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new Error('Empty Gemini response');
    }

    const parsed = parseJsonResponse(rawText);
    return {
      action: parsed.action || 'chat',
      reply: parsed.reply || 'জি, বলুন! আমি শুনছি।',
      reminder: parsed.reminder || null,
      cancelQuery: parsed.cancelQuery || null,
      provider: 'gemini'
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
