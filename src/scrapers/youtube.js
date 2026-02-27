const { google } = require('googleapis');
const db = require('../lib/db');
const { buildAffiliateUrl } = require('../lib/affiliate');

const youtube = google.youtube({ version: 'v3', auth: process.env.YOUTUBE_API_KEY });

// Search queries — broad enough to catch viral products, specific enough to filter noise
const SEARCH_QUERIES = [
  'product review 2025',
  'unboxing worth it',
  'amazon find 2025',
  'tiktok made me buy it',
  'gadget review',
  'beauty product review',
  'home gadget worth buying',
  'tech product unboxing',
  'viral product review',
  'kitchen gadget review',
];

// ~1 unit per search + 1 unit per video = ~110 units per run
// Budget: keep well under 10,000/day by running hourly (110 * 24 = 2,640/day)

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/**
 * Extract a product name from a YouTube video title.
 * Strips channel names, filler phrases, and keeps the core product mention.
 */
function extractProductName(title) {
  return title
    .replace(/^\[.*?\]\s*/g, '')                          // [Sponsored] etc
    .replace(/\|\s*.*/g, '')                              // | Channel Name
    .replace(/[-–]\s*(review|unboxing|test|hands.?on).*/gi, '')
    .replace(/\b(review|unboxing|worth it|worth buying|honest|full|detailed|in depth|vs\.?|comparison)\b/gi, '')
    .replace(/\b(2024|2025|new|latest|updated|best)\b/gi, '')
    .replace(/[!?*#@]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function looksLikeProduct(title) {
  // Skip pure vlogs, news, tutorials that sneak through
  const skip = [/how to/i, /tutorial/i, /vlog/i, /my day/i, /story time/i, /\bq&a\b/i];
  return !skip.some(p => p.test(title));
}

async function scrapeYouTube() {
  if (!process.env.YOUTUBE_API_KEY) {
    console.warn('  ⚠️  YOUTUBE_API_KEY not set — skipping YouTube scraper');
    return 0;
  }

  let totalFound = 0;
  const seen = new Set();

  for (const query of SEARCH_QUERIES) {
    try {
      // Search for recent videos (last 7 days), sorted by view count
      const searchRes = await youtube.search.list({
        part: ['snippet'],
        q: query,
        type: ['video'],
        order: 'viewCount',
        publishedAfter: new Date(Date.now() - 7 * 86400000).toISOString(),
        maxResults: 10,
        regionCode: 'US',
        relevanceLanguage: 'en',
        videoCategoryId: '26', // How-to & Style (catches most product reviews)
      });

      const items = searchRes.data.items || [];
      if (!items.length) continue;

      // Batch fetch video stats (1 API unit for up to 50 videos)
      const videoIds = items.map(v => v.id.videoId).filter(Boolean);
      const statsRes = await youtube.videos.list({
        part: ['statistics', 'snippet'],
        id: videoIds,
      });
      const statsMap = {};
      for (const v of statsRes.data.items || []) {
        statsMap[v.id] = v.statistics;
      }

      for (const item of items) {
        const title = item.snippet?.title || '';
        const videoId = item.id?.videoId;
        if (!videoId || !looksLikeProduct(title)) continue;

        const stats = statsMap[videoId] || {};
        const views = Number(stats.viewCount || 0);
        const likes = Number(stats.likeCount || 0);
        const comments = Number(stats.commentCount || 0);
        const engagement = likes + comments;

        // Skip low-engagement videos (probably not viral)
        if (views < 10000) continue;

        const productName = extractProductName(title);
        if (productName.length < 4 || seen.has(productName.toLowerCase())) continue;
        seen.add(productName.toLowerCase());

        const affiliateUrl = buildAffiliateUrl(productName);
        const publishedAt = item.snippet?.publishedAt || new Date().toISOString();

        const result = await db.query(
          `INSERT INTO products (name, platform, affiliate_url, total_views, total_engagement, mention_count)
           VALUES ($1, 'tiktok', $2, $3, $4, 1)
           ON CONFLICT (name, platform) DO UPDATE SET
             total_views = GREATEST(products.total_views, $3),
             total_engagement = products.total_engagement + $4,
             mention_count = products.mention_count + 1,
             scraped_at = NOW()
           RETURNING id`,
          [productName, affiliateUrl, views, engagement]
        );

        await db.query(
          `INSERT INTO mentions (product_id, platform, source_url, view_count, engagement_count, post_date)
           VALUES ($1, 'tiktok', $2, $3, $4, $5)`,
          [
            result.rows[0].id,
            `https://www.youtube.com/watch?v=${videoId}`,
            views,
            engagement,
            publishedAt,
          ]
        );

        totalFound++;
      }

      await sleep(500); // stay well within rate limits
    } catch (err) {
      if (err.code === 403) {
        console.error('  YouTube API quota exceeded for today — skipping remaining queries');
        break;
      }
      console.warn(`  YouTube error (${query}):`, err.message);
    }
  }

  return totalFound;
}

module.exports = { scrapeYouTube };
