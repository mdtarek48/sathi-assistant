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

function fetchWithTimeout(url, options = {}, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

export function shouldSearchWeb(text) {
  const clean = String(text || '').trim();
  if (!clean || clean.length < 4) return false;
  // Skip trivial greetings or pure reminder scheduling/listing commands
  const isPureGreeting = /^(?:হ্যালো|হাই|সালাম|আসসালামু\s*আলাইকুম|কেমন\s*আছো?|ধন্যবাদ|thanks|hi+|hello)\s*[!?.।]*$/i.test(clean);
  if (isPureGreeting) return false;
  const isReminderCommand = /(?:মনে\s*করিয়|মনে\s*করাই|রিমাইন্ডার|অ্যালার্ম|এলার্ম|remind\s*me|list\s*reminders|cancel\s*reminder|রিমাইন্ডার.*বাতিল|কী\s*কী\s*কাজ\s*আছে)/i.test(clean);
  if (isReminderCommand) return false;
  return true;
}

async function searchWikipedia(lang, query) {
  const url =
    `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search` +
    `&gsrsearch=${encodeURIComponent(query)}&gsrlimit=2&prop=extracts&exintro=1&explaintext=1&exchars=900&format=json`;
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'ShathiAssistant/1.0' } });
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

async function searchGoogleNews(query) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=bn&gl=BD&ceid=BD:bn`;
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) return [];
  const xml = await res.text();
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/g;
  let match;
  while ((match = itemRegex.exec(xml)) !== null && items.length < 5) {
    const block = match[1];
    const title = decodeHtmlEntities((block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '').trim();
    const pubDate = decodeHtmlEntities((block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '').trim();
    const source = decodeHtmlEntities((block.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1] || '').trim();
    const link = decodeHtmlEntities((block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '').trim();
    if (title) {
      items.push({
        source: source ? `সংবাদ (${source})` : 'Google News',
        title,
        snippet: pubDate ? `প্রকাশিত: ${pubDate}` : '',
        url: link
      });
    }
  }
  return items;
}

function detectCityForWeather(text) {
  const cities = [
    ['ঢাকা', 'Dhaka'], ['চট্টগ্রাম', 'Chittagong'], ['সিলেট', 'Sylhet'],
    ['রাজশাহী', 'Rajshahi'], ['খুলনা', 'Khulna'], ['বরিশাল', 'Barishal'],
    ['রংপুর', 'Rangpur'], ['ময়মনসিংহ', 'Mymensingh'], ['কুমিল্লা', 'Cumilla'],
    ['গাজীপুর', 'Gazipur'], ['কক্সবাজার', 'Coxs Bazar'], ['লন্ডন', 'London'],
    ['নিউইয়র্ক', 'New York'], ['দুবাই', 'Dubai'], ['রিয়াদ', 'Riyadh'], ['কলকাতা', 'Kolkata']
  ];
  const lower = text.toLowerCase();
  for (const [bn, en] of cities) {
    if (text.includes(bn) || lower.includes(en.toLowerCase())) {
      return { label: bn, query: en };
    }
  }
  return { label: 'ঢাকা', query: 'Dhaka' };
}

async function fetchLiveWeather(text) {
  if (!/(?:আবহাওয়া|তাপমাত্রা|বৃষ্টি|গরম|শীত|weather|temperature|forecast|rain)/i.test(text)) {
    return null;
  }
  const city = detectCityForWeather(text);
  const geoRes = await fetchWithTimeout(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city.query)}&count=1&format=json`
  );
  if (!geoRes.ok) return null;
  const geo = await geoRes.json();
  const loc = geo?.results?.[0];
  if (!loc) return null;

  const wxRes = await fetchWithTimeout(
    `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2`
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
  if (!/(?:ডলার|টাকা|ইউরো|পাউন্ড|রিয়াল|দিরহাম|রুপি|মুদ্রা|এক্সচেঞ্জ|dollar|usd|bdt|eur|gbp|sar|inr|exchange\s*rate|currency)/i.test(text)) {
    return null;
  }
  const res = await fetchWithTimeout('https://open.er-api.com/v6/latest/USD');
  if (!res.ok) return null;
  const data = await res.json();
  const r = data?.rates;
  if (!r?.BDT) return null;

  const usdToBdt = r.BDT.toFixed(2);
  const eurToBdt = r.EUR ? (r.BDT / r.EUR).toFixed(2) : null;
  const gbpToBdt = r.GBP ? (r.BDT / r.GBP).toFixed(2) : null;
  const sarToBdt = r.SAR ? (r.BDT / r.SAR).toFixed(2) : null;
  const inrToBdt = r.INR ? (r.BDT / r.INR).toFixed(2) : null;

  return {
    source: 'ExchangeRate API (লাইভ)',
    title: 'আজকের লাইভ বৈদেশিক মুদ্রার রেট (বাংলাদেশি টাকা)',
    snippet: `1 USD = ${usdToBdt} BDT` +
      (eurToBdt ? `, 1 EUR = ${eurToBdt} BDT` : '') +
      (gbpToBdt ? `, 1 GBP = ${gbpToBdt} BDT` : '') +
      (sarToBdt ? `, 1 SAR (রিয়াল) = ${sarToBdt} BDT` : '') +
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
  });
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
  if (!shouldSearchWeb(query)) {
    return { searched: false, results: [] };
  }

  const tasks = [
    fetchLiveWeather(query),
    fetchLiveCurrency(query),
    searchWikipedia('bn', query),
    searchWikipedia('en', query),
    searchGoogleNews(query),
    searchTavily(query)
  ];

  const settled = await Promise.allSettled(tasks);
  const results = [];

  for (const item of settled) {
    if (item.status !== 'fulfilled' || !item.value) continue;
    if (Array.isArray(item.value)) {
      results.push(...item.value);
    } else {
      results.push(item.value);
    }
  }

  return {
    searched: results.length > 0,
    results: results.slice(0, 8)
  };
}
