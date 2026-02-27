const Snoowrap = require('snoowrap');
const db = require('../lib/db');
const { buildAffiliateUrl } = require('../lib/affiliate');
const { calculateViralScore } = require('../lib/viral-score');

const SUBREDDITS = [
  'BuyItForLife', 'deals', 'frugalmalefashion', 'ProductPorn',
  'shutupandtakemymoney', 'MechanicalKeyboards', 'hometheater',
  'skincareaddiction', 'Coffee', 'Cooking'
];

// Patterns that suggest a product mention
const PRODUCT_PATTERNS = [
  /review/i, /unboxing/i, /worth it/i, /recommend/i, /bought/i,
  /purchase/i, /picked up/i, /just got/i, /love my/i, /best .{3,30} (i|I)'ve/i
];

function looksLikeProduct(text) {
  return PRODUCT_PATTERNS.some(p => p.test(text));
}

function extractProductName(title) {
  // Remove common filler phrases and clean up
  return title
    .replace(/^\[.*?\]\s*/g, '')           // remove [tags]
    .replace(/\s*[-–|:]\s*.*/g, '')         // truncate at separator
    .replace(/\b(review|unboxing|deal|sale|discount)\b/gi, '')
    .replace(/[^\w\s$]/g, ' ')
    .trim()
    .slice(0, 80);
}

async function scrapeReddit() {
  const reddit = new Snoowrap({
    userAgent: process.env.REDDIT_USER_AGENT || 'hypedb-scraper/1.0',
    clientId: process.env.REDDIT_CLIENT_ID,
    clientSecret: process.env.REDDIT_CLIENT_SECRET,
    username: process.env.REDDIT_USERNAME || '',
    password: process.env.REDDIT_PASSWORD || '',
    // For script auth without username/password, use accessToken flow
    // but snoowrap handles client_credentials for read-only
  });

  let totalFound = 0;

  for (const subreddit of SUBREDDITS) {
    try {
      console.log(`  Scraping r/${subreddit}...`);
      const posts = await reddit.getSubreddit(subreddit).getHot({ limit: 25 });

      for (const post of posts) {
        const title = post.title || '';
        const score = post.score || 0;
        const comments = post.num_comments || 0;

        if (!looksLikeProduct(title) && score < 100) continue;

        const productName = extractProductName(title);
        if (productName.length < 5) continue;

        const affiliateUrl = buildAffiliateUrl(productName);

        // Upsert product
        const result = await db.query(
          `INSERT INTO products (name, platform, affiliate_url, mention_count)
           VALUES ($1, 'reddit', $2, 1)
           ON CONFLICT (name, platform) DO UPDATE SET
             mention_count = products.mention_count + 1,
             scraped_at = NOW()
           RETURNING id`,
          [productName, affiliateUrl]
        );
        const productId = result.rows[0].id;

        // Insert mention
        await db.query(
          `INSERT INTO mentions (product_id, platform, source_url, engagement_count, post_date)
           VALUES ($1, 'reddit', $2, $3, to_timestamp($4))`,
          [productId, `https://reddit.com${post.permalink}`, score + comments, post.created_utc]
        );

        // Recalculate viral score
        const mentions = await db.query('SELECT * FROM mentions WHERE product_id = $1', [productId]);
        const vs = calculateViralScore({ id: productId }, mentions.rows);
        await db.query(
          'UPDATE products SET viral_score=$2, velocity_multiplier=$3, total_engagement=$4, mention_count=(SELECT COUNT(*) FROM mentions WHERE product_id=$1) WHERE id=$1',
          [productId, vs.score, vs.velocityMultiplier, vs.totalEngagement]
        );

        totalFound++;
      }

      // Rate limit: wait 1s between subreddits
      await new Promise(r => setTimeout(r, 1000));
    } catch (err) {
      console.error(`  Error scraping r/${subreddit}:`, err.message);
    }
  }

  return totalFound;
}

module.exports = { scrapeReddit };
