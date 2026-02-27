const fetch = require('node-fetch');
const db = require('../lib/db');
const { buildAffiliateUrl } = require('../lib/affiliate');
const { calculateViralScore } = require('../lib/viral-score');

// TikTok Creative Center - public data, no auth needed
const TIKTOK_CC_URL = 'https://ads.tiktok.com/creative_radar_api/v1/popular_trend/hashtag/list';

const PRODUCT_KEYWORDS = [
  'review', 'unboxing', 'worth', 'haul', 'find', 'buy', 'shop',
  'product', 'amazon', 'tiktokshop', 'tiktokmademebuyit'
];

function isProductHashtag(tag) {
  const lower = tag.toLowerCase();
  return PRODUCT_KEYWORDS.some(k => lower.includes(k)) ||
    /^[a-z]+(review|haul|finds?)$/i.test(tag);
}

async function scrapeTikTok() {
  let totalFound = 0;

  try {
    const response = await fetch(
      `${TIKTOK_CC_URL}?period=7&page=1&limit=50&country_code=US`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; hypedb-scraper/1.0)',
          'Referer': 'https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/pad/en',
        },
        timeout: 10000,
      }
    );

    if (!response.ok) {
      console.warn('  TikTok CC returned:', response.status);
      return 0;
    }

    const data = await response.json();
    const hashtags = data?.data?.list || [];

    for (const item of hashtags) {
      const tag = item?.hashtag_name || item?.tag_name || '';
      const views = Number(item?.video_views || item?.publish_cnt || 0);

      if (!isProductHashtag(tag)) continue;
      if (views < 10000) continue;

      // Clean tag into product name
      const productName = tag
        .replace(/^#/, '')
        .replace(/tiktokmademebuyit/i, '')
        .replace(/review|haul|finds?|unboxing/gi, '')
        .replace(/([A-Z])/g, ' $1')   // CamelCase to spaces
        .trim();

      if (productName.length < 3) continue;

      const affiliateUrl = buildAffiliateUrl(productName);

      const result = await db.query(
        `INSERT INTO products (name, platform, affiliate_url, total_views, mention_count)
         VALUES ($1, 'tiktok', $2, $3, 1)
         ON CONFLICT (name, platform) DO UPDATE SET
           total_views = GREATEST(products.total_views, $3),
           mention_count = products.mention_count + 1,
           scraped_at = NOW()
         RETURNING id`,
        [productName, affiliateUrl, views]
      );
      const productId = result.rows[0].id;

      await db.query(
        `INSERT INTO mentions (product_id, platform, source_url, view_count, post_date)
         VALUES ($1, 'tiktok', $2, $3, NOW())`,
        [productId, `https://www.tiktok.com/tag/${tag}`, views]
      );

      const mentions = await db.query('SELECT * FROM mentions WHERE product_id = $1', [productId]);
      const vs = calculateViralScore({ id: productId }, mentions.rows);
      await db.query(
        'UPDATE products SET viral_score=$2, velocity_multiplier=$3, total_views=$4 WHERE id=$1',
        [productId, vs.score, vs.velocityMultiplier, views]
      );

      totalFound++;
    }
  } catch (err) {
    console.error('  TikTok scraper error:', err.message);
  }

  return totalFound;
}

module.exports = { scrapeTikTok };
