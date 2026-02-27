const googleTrends = require('google-trends-api');
const db = require('../lib/db');
const { buildAffiliateUrl } = require('../lib/affiliate');
const { calculateViralScore } = require('../lib/viral-score');

// Seed keywords — Google Trends finds related rising queries
const SEED_KEYWORDS = [
  'best product',
  'product review',
  'amazon find',
  'viral product',
  'tiktok product',
  'unboxing',
  'worth buying',
  'gadget',
  'home gadget',
  'beauty product',
];

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function cleanProductName(query) {
  return query
    .replace(/\b(review|price|buy|cheap|best|amazon|where to|how to|what is|is it)\b/gi, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchRelatedQueries(keyword) {
  try {
    const result = await googleTrends.relatedQueries({ keyword, geo: 'US' });
    const data = JSON.parse(result);
    const rising = data?.default?.rankedList?.[0]?.rankedKeyword || []; // "rising" queries
    return rising.map(r => ({ query: r.query, value: r.value }));
  } catch (err) {
    console.warn(`  Trends error for "${keyword}":`, err.message);
    return [];
  }
}

async function fetchDailyTrends() {
  try {
    const result = await googleTrends.dailyTrends({ geo: 'US' });
    const data = JSON.parse(result);
    const trends = data?.default?.trendingSearchesDays?.[0]?.trendingSearches || [];
    return trends.map(t => ({
      query: t.title?.query || '',
      traffic: t.formattedTraffic || '0',
      articles: t.articles?.length || 0,
    })).filter(t => t.query.length > 3);
  } catch (err) {
    console.warn('  Daily trends error:', err.message);
    return [];
  }
}

// Heuristic: does this trending query look like a product?
const PRODUCT_INDICATORS = [
  /\b(buy|review|price|deal|discount|sale|shop|order|product)\b/i,
  /\b(gadget|device|tool|kit|set|pack|bundle)\b/i,
  /\b(amazon|walmart|target|ebay)\b/i,
  /\b(cream|serum|mask|supplement|vitamin)\b/i,
  /\b(headphone|speaker|charger|cable|stand|case|bag|watch)\b/i,
];

function looksLikeProduct(query) {
  return PRODUCT_INDICATORS.some(p => p.test(query));
}

async function scrapeTrends() {
  let totalFound = 0;
  const seen = new Set();

  // 1. Daily trending searches — filter for product-like terms
  console.log('  Fetching Google Daily Trends...');
  const daily = await fetchDailyTrends();
  for (const t of daily) {
    if (!looksLikeProduct(t.query)) continue;
    const name = cleanProductName(t.query);
    if (name.length < 4 || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());

    const traffic = parseInt((t.traffic || '0').replace(/[^0-9]/g, '')) || 0;
    const viralScore = Math.min(90, Math.round(30 + (traffic / 10000)));

    try {
      const result = await db.query(
        `INSERT INTO products (name, platform, affiliate_url, viral_score, mention_count)
         VALUES ($1, 'tiktok', $2, $3, 1)
         ON CONFLICT (name, platform) DO UPDATE SET
           viral_score = GREATEST(products.viral_score, $3),
           mention_count = products.mention_count + 1,
           scraped_at = NOW()
         RETURNING id`,
        [name, buildAffiliateUrl(name), viralScore]
      );

      await db.query(
        `INSERT INTO mentions (product_id, platform, source_url, view_count, post_date)
         VALUES ($1, 'tiktok', $2, $3, NOW())`,
        [result.rows[0].id, `https://trends.google.com/trends/explore?q=${encodeURIComponent(t.query)}&geo=US`, traffic]
      );

      totalFound++;
    } catch (err) {
      // ignore individual insert errors
    }
  }

  await sleep(2000);

  // 2. Related rising queries from seed keywords
  console.log('  Fetching related rising queries...');
  for (const seed of SEED_KEYWORDS.slice(0, 5)) { // limit to 5 to avoid rate limits
    const queries = await fetchRelatedQueries(seed);

    for (const q of queries.slice(0, 10)) {
      if (!looksLikeProduct(q.query)) continue;
      const name = cleanProductName(q.query);
      if (name.length < 4 || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());

      // value is % increase for "Breakout" or a number for rising %
      const isBreakout = q.value === 'Breakout';
      const viralScore = isBreakout ? 85 : Math.min(80, Math.round(40 + (q.value / 100)));

      try {
        const result = await db.query(
          `INSERT INTO products (name, platform, affiliate_url, viral_score, mention_count)
           VALUES ($1, 'tiktok', $2, $3, 1)
           ON CONFLICT (name, platform) DO UPDATE SET
             viral_score = GREATEST(products.viral_score, $3),
             mention_count = products.mention_count + 1,
             scraped_at = NOW()
           RETURNING id`,
          [name, buildAffiliateUrl(name), viralScore]
        );

        await db.query(
          `INSERT INTO mentions (product_id, platform, source_url, engagement_count, post_date)
           VALUES ($1, 'tiktok', $2, $3, NOW())`,
          [result.rows[0].id, `https://trends.google.com/trends/explore?q=${encodeURIComponent(q.query)}&geo=US`, isBreakout ? 9999 : q.value]
        );

        totalFound++;
      } catch (err) {
        // ignore
      }
    }

    await sleep(1500); // Google rate limit is aggressive
  }

  return totalFound;
}

module.exports = { scrapeTrends };
