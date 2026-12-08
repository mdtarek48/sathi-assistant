const WEATHER_CODES_BN = {
  0: 'পরিষ্কার আকাশ',
  1: 'প্রায় পরিষ্কার',
  2: 'আংশিক মেঘলা',
  3: 'মেঘলা আকাশ',
  45: 'কুয়াশা',
  48: 'ঘন কুয়াশা',
  51: 'হালকা গুঁড়ি গুঁড়ি বৃষ্টি',
  53: 'মাঝারি গুঁড়ি গুঁড়ি বৃষ্টি',
  55: 'ঘন গুঁড়ি গুঁড়ি বৃষ্টি',
  61: 'হালকা বৃষ্টি',
  63: 'মাঝারি বৃষ্টি',
  65: 'ভারী বৃষ্টি',
  80: 'হালকা দমকা বৃষ্টি',
  81: 'মাঝারি দমকা বৃষ্টি',
  82: 'ভারী দমকা বৃষ্টি',
  95: 'বজ্রসহ বৃষ্টি'
};

const CITY_LIST = [
  ['ঢাকা', 'Dhaka'], ['চট্টগ্রাম', 'Chittagong'], ['সিলেট', 'Sylhet'],
  ['রাজশাহী', 'Rajshahi'], ['খুলনা', 'Khulna'], ['বরিশাল', 'Barishal'],
  ['রংপুর', 'Rangpur'], ['ময়মনসিংহ', 'Mymensingh'], ['কুমিল্লা', 'Cumilla'],
  ['গাজীপুর', 'Gazipur'], ['নারায়ণগঞ্জ', 'Narayanganj'], ['কক্সবাজার', 'Coxs Bazar'],
  ['বগুড়া', 'Bogura'], ['যশোর', 'Jessore'], ['দিনাজপুর', 'Dinajpur'],
  ['ফেনী', 'Feni'], ['নোয়াখালী', 'Noakhali'], ['টাঙ্গাইল', 'Tangail'],
  ['পাবনা', 'Pabna'], ['কুষ্টিয়া', 'Kushtia'], ['ব্রাহ্মণবাড়িয়া', 'Brahmanbaria'],
  ['চাঁদপুর', 'Chandpur'], ['মাদারীপুর', 'Madaripur'], ['ফরিদপুর', 'Faridpur'],
  ['সাতক্ষীরা', 'Satkhira'], ['জামালপুর', 'Jamalpur'], ['টাঙ্গাইল', 'Tangail'],
  ['কিশোরগঞ্জ', 'Kishoreganj'], ['নরসিংদী', 'Narsingdi'], ['হবিগঞ্জ', 'Habiganj'],
  ['মৌলভীবাজার', 'Moulvibazar'], ['সুনামগঞ্জ', 'Sunamganj'], ['সাভার', 'Savar'],
  ['লন্ডন', 'London'], ['নিউইয়র্ক', 'New York'], ['দুবাই', 'Dubai'],
  ['রিয়াদ', 'Riyadh'], ['কলকাতা', 'Kolkata'], ['দিল্লি', 'Delhi'],
  ['সিঙ্গাপুর', 'Singapore'], ['কুয়ালালামপুর', 'Kuala Lumpur'], ['টোকিও', 'Tokyo']
];

const NEWS_PATTERN = /(?:খবর|সংবাদ|নিউজ|হেডলাইন|শিরোনাম|ঘটনা|আপডেট|তাজা|আজকের\s*(?:খবর|সংবাদ|ঘটনা|তাজা)|সর্বশেষ|ব্রেকিং|খেলা|ক্রিকেট|ফুটবল|ম্যাচ|স্কোর|নির্বাচন|অর্থনীতি|সোনার\s*দাম|বাজারদর|শেয়ার\s*বাজার|দাম\s*কত|news|headline|breaking|latest|score|match|update)/i;
const WEATHER_PATTERN = /(?:আবহাওয়া|আবহাওয়া|তাপমাত্রা|বৃষ্টি|গরম|শীত|ঝড়|ঝড়|weather|temperature|forecast|rain)/i;
const CURRENCY_PATTERN = /(?:ডলার|টাকা|ইউরো|পাউন্ড|রিয়াল|রিয়াল|দিরহাম|রুপি|মুদ্রা|এক্সচেঞ্জ|dollar|usd|bdt|eur|gbp|sar|inr|aed|exchange\s*rate|currency)/i;
const WIKI_PATTERN = /(?:ইতিহাস|রাজধানী|জনসংখ্যা|সংজ্ঞা|আবিষ্কার|মুক্তিযুদ্ধ|সম্পর্কে|জীবনী|সাল|বৃহত্তম|দীর্ঘতম|ক্ষুদ্রতম|সর্বোচ্চ|কী\s*জিনিস|কে\s*(?:ছিলেন|আবিষ্কার|লিখেছেন|প্রতিষ্ঠা)|who\s+(?:is|was|invented|wrote)|capital\s+of|population\s+of|history\s+of|define\b)/i;
const PERSONAL_OR_CHIT_PATTERN = /(?:তোমার\s*নাম|তোমার\s*বয়স|তুমি\s*কে|তুমি\s*(?:কী|কি).*করো|তোমার\s*পরিচয়|who\s*are\s*you|what\s*is\s*your\s*name|how\s*are\s*you|what\s*can\s*you\s*do)/i;

const SEARCH_CACHE = new Map();
const CACHE_TTL_MS = 45 * 1000;

function fetchWithTimeout(url, options = {}, timeoutMs = 1600) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripHtmlTags(str) {
  return decodeHtmlEntities(str)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function shouldSearchWeb(text) {
  const clean = String(text || '').trim();
  if (!clean || clean.length < 3) return false;
  const isPureGreeting = /^(?:হ্যালো|হাই|সালাম|আসসালামু\s*আলাইকুম|কেমন\s*আছো?|ধন্যবাদ|ভালো\s*আছি|হ্যাঁ|জ্বী|জি|thanks|thank\s*you|hi+|hello|ok|okay|yes|ঠিক\s*আছে)\s*[!?.।]*$/i.test(clean);
  if (isPureGreeting) return false;
  if (PERSONAL_OR_CHIT_PATTERN.test(clean)) return false;
  if (/(?:কয়টা\s*বাজে|সময়\s*কত|what\s*time|আজ(?:কের)?\s*তারিখ|আজ\s*(?:কী|কি)\s*বার)/i.test(clean)) return false;
  const isReminderCommand = /(?:মনে\s*করিয়|মনে\s*করাই|রিমাইন্ডার|অ্যালার্ম|এলার্ম|remind\s*me|list\s*reminders|cancel\s*reminder|রিমাইন্ডার.*বাতিল|কী\s*কী\s*কাজ\s*আছে)/i.test(clean);
  if (isReminderCommand) return false;
  const isNoteCommand = /(?:নোট\s*(?:কর|লেখ|রাখ|দেখা|আপডেট|বদল|মুছ)|নোটে\s*(?:যোগ|লেখ|বসা|আপডেট)|টাকা\s*(?:পাবো|পাবে|দিয়েছে|পরিশোধ|শোধ)|হিসাব\s*(?:রাখ|দেখা|আপডেট))/i.test(clean);
  if (isNoteCommand) return false;
  return true;
}

export function classifySearchIntent(text) {
  const clean = String(text || '').trim();
  if (!shouldSearchWeb(clean)) {
    return { needsSearch: false, isNews: false, isWeather: false, isCurrency: false, isWiki: false };
  }
  const isNews = NEWS_PATTERN.test(clean);
  const isWeather = WEATHER_PATTERN.test(clean);
  const isCurrency = CURRENCY_PATTERN.test(clean);
  const isWiki = !isWeather && !isCurrency && WIKI_PATTERN.test(clean);
  return {
    needsSearch: Boolean(isNews || isWeather || isCurrency || isWiki || process.env.TAVILY_API_KEY?.trim()),
    isNews,
    isWeather,
    isCurrency,
    isWiki
  };
}

function extractSearchKeywords(query) {
  return String(query || '')
    .replace(/(?:সাথী|দয়া\s*করে|প্লিজ|অনুগ্রহ\s*করে|একটু|আমাকে|আমার|বলো\s*তো|বলো|বলেন|বলুন|জানাও|দাও|দিন|দেখাও|তাড়াতাড়ি|দ্রুত|এখন|আজকে|আজকের|সর্বশেষ|তাজা|সাম্প্রতিক|নতুন|খবর|সংবাদ|নিউজ|শিরোনাম|হেডলাইন|সম্পর্কে|বিস্তারিত|কী\s*অবস্থা|কী|কি|হয়েছে|হলো|হল|কেমন|আছে)/gi, ' ')
    .replace(/\b(?:please|tell\s*me|fast|quickly|latest|today|todays|news|headlines|update|about|what\s*is)\b/gi, ' ')
    .replace(/[?!।,'"`~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatNewsAge(pubDateStr) {
  const ms = Date.parse(pubDateStr);
  if (Number.isNaN(ms)) return { ms: 0, label: pubDateStr || '' };
  const diffMins = Math.max(0, Math.round((Date.now() - ms) / 60000));
  let ageText = '';
  if (diffMins < 60) ageText = `${diffMins} মিনিট আগে`;
  else if (diffMins < 24 * 60) ageText = `${Math.floor(diffMins / 60)} ঘণ্টা আগে`;
  else ageText = `${Math.floor(diffMins / (24 * 60))} দিন আগে`;

  const dhakaTime = new Date(ms + 6 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ');
  return { ms, label: `${ageText} (${dhakaTime} BDT)` };
}

function parseGoogleNewsRss(xml, maxItems = 6) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/g;
  let match;
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const title = stripHtmlTags((block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
    const pubDate = decodeHtmlEntities((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '').trim();
    const source = stripHtmlTags((block.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1] || '');
    const link = decodeHtmlEntities((block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '').trim();
    const desc = stripHtmlTags((block.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || '');
    if (!title) continue;

    const age = formatNewsAge(pubDate);
    items.push({
      source: source ? `সংবাদ (${source})` : 'Google News',
      title,
      snippet: [age.label ? `সময়: ${age.label}` : '', desc && desc !== title ? desc.slice(0, 220) : '']
        .filter(Boolean)
        .join(' | '),
      url: link,
      _ts: age.ms
    });
  }

  items.sort((a, b) => b._ts - a._ts);
  return items.slice(0, maxItems).map(({ _ts, ...rest }) => rest);
}

async function fetchRssFeed(url, maxItems = 6) {
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 1600);
  if (!res.ok) return [];
  const xml = await res.text();
  return parseGoogleNewsRss(xml, maxItems);
}

async function searchGoogleNews(query) {
  const lower = String(query || '').toLowerCase();
  const keywords = extractSearchKeywords(query);
  const asksGeneralNews = !keywords || keywords.length < 3 || /^(?:বাংলাদেশ|দেশ|সারা\s*দেশ|বিশ্ব|bangladesh|world)$/i.test(keywords);

  const feedUrls = [];
  if (asksGeneralNews) {
    if (/বিশ্ব|আন্তর্জাতিক|world|international/i.test(lower)) {
      feedUrls.push('https://news.google.com/rss/headlines/section/topic/WORLD?hl=bn&gl=BD&ceid=BD:bn');
    } else if (/খেলা|ক্রিকেট|ফুটবল|sports|cricket|football/i.test(lower)) {
      feedUrls.push('https://news.google.com/rss/headlines/section/topic/SPORTS?hl=bn&gl=BD&ceid=BD:bn');
    } else if (/ব্যবসা|অর্থনীতি|বাজার|শেয়ার|সোনা|business|economy|gold/i.test(lower)) {
      feedUrls.push('https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=bn&gl=BD&ceid=BD:bn');
    } else if (/প্রযুক্তি|টেক|tech|technology/i.test(lower)) {
      feedUrls.push('https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=bn&gl=BD&ceid=BD:bn');
    }
    feedUrls.push('https://news.google.com/rss?hl=bn&gl=BD&ceid=BD:bn');
  } else {
    feedUrls.push(`https://news.google.com/rss/search?q=${encodeURIComponent(keywords)}&hl=bn&gl=BD&ceid=BD:bn`);
    if (NEWS_PATTERN.test(query)) {
      feedUrls.push('https://news.google.com/rss?hl=bn&gl=BD&ceid=BD:bn');
    }
  }

  const settled = await Promise.allSettled(feedUrls.slice(0, 2).map((u) => fetchRssFeed(u, 6)));
  const merged = [];
  const seenTitles = new Set();
  for (const s of settled) {
    if (s.status !== 'fulfilled') continue;
    for (const item of s.value) {
      if (!seenTitles.has(item.title)) {
        seenTitles.add(item.title);
        merged.push(item);
      }
    }
  }
  return merged.slice(0, 6);
}

async function searchWikipedia(lang, query) {
  const cleaned = extractSearchKeywords(query) || query;
  if (!cleaned || cleaned.length < 2) return [];
  const url =
    `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search` +
    `&gsrsearch=${encodeURIComponent(cleaned)}&gsrlimit=2&prop=extracts&exintro=1&explaintext=1&exchars=750&format=json`;
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'MyAssistant/1.0' } }, 1500);
  if (!res.ok) return [];
  const data = await res.json();
  const pages = Object.values(data?.query?.pages || {});
  return pages
    .filter((p) => p?.extract)
    .map((p) => ({
      source: lang === 'bn' ? 'বাংলা উইকিপিডিয়া' : 'English Wikipedia',
      title: p.title,
      snippet: p.extract.trim(),
      url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`
    }));
}

function detectCityForWeather(text) {
  const lower = text.toLowerCase();
  for (const [bn, en] of CITY_LIST) {
    if (text.includes(bn) || lower.includes(en.toLowerCase())) {
      return { label: bn, query: en, explicit: true };
    }
  }
  const enMatch = text.match(/(?:weather|temperature|forecast)\s+(?:in|of|at|for)\s+([a-zA-Z\s]{2,30})/i);
  if (enMatch) {
    const city = enMatch[1].trim();
    return { label: city, query: city, explicit: true };
  }
  const bnMatch = text.match(/([^\s,।?!]{2,25})(?:এর|-এর|ের)\s*(?:আবহাওয়া|আবহাওয়া|তাপমাত্রা|বৃষ্টি)/);
  if (bnMatch) {
    const rawCity = bnMatch[1].trim();
    if (!/^(?:আজ|আজক|এখন|বর্তমান|সেখান|এখান|বাংলাদেশ)$/i.test(rawCity)) {
      return { label: rawCity, query: rawCity, explicit: true };
    }
  }
  return { label: 'ঢাকা', query: 'Dhaka', explicit: false };
}

async function fetchLiveWeather(text) {
  if (!WEATHER_PATTERN.test(text)) {
    return null;
  }
  const city = detectCityForWeather(text);
  const geoRes = await fetchWithTimeout(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city.query)}&count=1&format=json`,
    {},
    1500
  );
  if (!geoRes.ok) return null;
  const geo = await geoRes.json();
  const loc = geo?.results?.[0];
  if (!loc) return null;

  const wxRes = await fetchWithTimeout(
    `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2`,
    {},
    1500
  );
  if (!wxRes.ok) return null;
  const wx = await wxRes.json();
  const c = wx.current;
  if (!c) return null;

  const condition = WEATHER_CODES_BN[c.weather_code] || `Weather code ${c.weather_code}`;
  const maxT = wx.daily?.temperature_2m_max?.[0];
  const minT = wx.daily?.temperature_2m_min?.[0];
  const rainProb = wx.daily?.precipitation_probability_max?.[0];

  return {
    source: 'Open-Meteo লাইভ আবহাওয়া',
    title: `${loc.name} (${city.label}) বর্তমান আবহাওয়া`,
    snippet: `তাপমাত্রা: ${c.temperature_2m}°C (অনুভূত ${c.apparent_temperature}°C), অবস্থা: ${condition}, আর্দ্রতা: ${c.relative_humidity_2m}%, বাতাস: ${c.wind_speed_10m} km/h। আজকের সর্বোচ্চ ${maxT}°C / সর্বনিম্ন ${minT}°C, বৃষ্টির সম্ভাবনা ${rainProb}%। (সময়: ${c.time})`,
    url: 'https://open-meteo.com'
  };
}

async function fetchLiveCurrency(text) {
  if (!CURRENCY_PATTERN.test(text)) {
    return null;
  }
  const res = await fetchWithTimeout('https://open.er-api.com/v6/latest/USD', {}, 1600);
  if (!res.ok) return null;
  const data = await res.json();
  const r = data?.rates;
  if (!r?.BDT) return null;

  const usdToBdt = r.BDT.toFixed(2);
  const eurToBdt = r.EUR ? (r.BDT / r.EUR).toFixed(2) : null;
  const gbpToBdt = r.GBP ? (r.BDT / r.GBP).toFixed(2) : null;
  const sarToBdt = r.SAR ? (r.BDT / r.SAR).toFixed(2) : null;
  const inrToBdt = r.INR ? (r.BDT / r.INR).toFixed(2) : null;
  const aedToBdt = r.AED ? (r.BDT / r.AED).toFixed(2) : null;

  return {
    source: 'ExchangeRate API (লাইভ)',
    title: 'আজকের লাইভ বৈদেশিক মুদ্রার রেট (বাংলাদেশি টাকা)',
    snippet: `1 USD = ${usdToBdt} BDT` +
      (eurToBdt ? `, 1 EUR = ${eurToBdt} BDT` : '') +
      (gbpToBdt ? `, 1 GBP = ${gbpToBdt} BDT` : '') +
      (sarToBdt ? `, 1 SAR (রিয়াল) = ${sarToBdt} BDT` : '') +
      (aedToBdt ? `, 1 AED (দিরহাম) = ${aedToBdt} BDT` : '') +
      (inrToBdt ? `, 1 INR (রুপি) = ${inrToBdt} BDT` : '') +
      ` (আপডেট: ${data.time_last_update_utc})`,
    url: 'https://open.er-api.com'
  };
}

async function searchTavily(query) {
  const key = process.env.TAVILY_API_KEY?.trim();
  if (!key) return [];
  const res = await fetchWithTimeout('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: key,
      query,
      search_depth: 'basic',
      max_results: 4,
      include_answer: true
    })
  }, 2500);
  if (!res.ok) return [];
  const data = await res.json();
  return (data.results || []).map((item) => ({
    source: 'Web Search',
    title: item.title,
    snippet: item.content,
    url: item.url
  }));
}

export async function runLiveWebSearch(query) {
  const intent = classifySearchIntent(query);
  if (!intent.needsSearch) {
    return { searched: false, results: [], intent };
  }

  const cacheKey = `${intent.isNews ? 'N' : ''}${intent.isWeather ? 'W' : ''}${intent.isCurrency ? 'C' : ''}${intent.isWiki ? 'K' : ''}:${String(query || '').trim().toLowerCase()}`;
  const cached = SEARCH_CACHE.get(cacheKey);
  if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
    return cached.value;
  }

  const weatherResults = [];
  const currencyResults = [];
  const newsResults = [];
  const wikiResults = [];
  const tavilyResults = [];

  const collectInto = (bucket, promise) =>
    Promise.resolve(promise)
      .then((val) => {
        if (!val) return;
        if (Array.isArray(val)) bucket.push(...val);
        else bucket.push(val);
      })
      .catch(() => {});

  const tasks = [];
  if (intent.isWeather) tasks.push(collectInto(weatherResults, fetchLiveWeather(query)));
  if (intent.isCurrency) tasks.push(collectInto(currencyResults, fetchLiveCurrency(query)));
  if (intent.isNews) {
    tasks.push(collectInto(newsResults, searchGoogleNews(query)));
  }
  if (intent.isWiki) {
    tasks.push(collectInto(wikiResults, searchWikipedia('bn', query)));
    tasks.push(collectInto(wikiResults, searchWikipedia('en', query)));
  }
  if (process.env.TAVILY_API_KEY?.trim()) {
    tasks.push(collectInto(tavilyResults, searchTavily(query)));
  }

  if (tasks.length === 0) {
    return { searched: false, results: [], intent };
  }

  // Hard 1.7s cap so slow feeds never delay the reply; keeps whatever finished in time
  await Promise.race([
    Promise.allSettled(tasks),
    new Promise((resolve) => setTimeout(resolve, 1700))
  ]);

  const ordered = intent.isNews
    ? [...weatherResults, ...currencyResults, ...newsResults, ...tavilyResults, ...wikiResults]
    : [...weatherResults, ...currencyResults, ...wikiResults, ...tavilyResults, ...newsResults];

  const value = {
    searched: ordered.length > 0,
    results: ordered.slice(0, 8),
    intent
  };
  if (value.searched) {
    SEARCH_CACHE.set(cacheKey, { ts: Date.now(), value });
    if (SEARCH_CACHE.size > 40) {
      const oldestKey = SEARCH_CACHE.keys().next().value;
      SEARCH_CACHE.delete(oldestKey);
    }
  }
  return value;
}
