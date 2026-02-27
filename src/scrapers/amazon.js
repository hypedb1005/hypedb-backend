const fetch = require('node-fetch');
const cheerio = require('cheerio');
const db = require('../lib/db');
const { buildAffiliateUrl, extractAsin } = require('../lib/affiliate');
const { calculateViralScore } = require('../lib/viral-score');

// Amazon Best Sellers categories worth scraping for trending products
const CATEGORIES = [
  { name: 'electronics',    url: 'https://www.amazon.com/Best-Sellers-Electronics/zgbs/electronics/' },
  { name: 'beauty',         url: 'https://www.amazon.com/Best-Sellers-Beauty/zgbs/beauty/' },
  { name: 'kitchen',        url: 'https://www.amazon.com/Best-Sellers-Kitchen-Dining/zgbs/kitchen/' },
  { name: 'sports',         url: 'https://www.amazon.com/Best-Sellers-Sports-Outdoors/zgbs/sporting-goods/' },
  { name: 'health',         url: 'https://www.amazon.com/Best-Sellers-Health-Personal-Care/zgbs/hpc/' },
  { name: 'gadgets',        url: 'https://www.amazon.com/Best-Sellers-Amazon-Devices-Accessories/zgbs/amazon-devices/' },
  { name: 'home',           url: 'https://www.amazon.com/Best-Sellers-Home-Garden/zgbs/garden/' },
  { name: 'toys',           url: 'https://www.amazon.com/Best-Sellers-Toys-Games/zgbs/toys-and-games/' },
];

// Rotate user agents to avoid blocks
const USER_AGENTS = [
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
];

function randomUA() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function fetchPage(url) {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': randomUA(),
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
        'Accept-Encoding': 'gzip, deflate, br',
        'Connection': 'keep-alive',
        'Cache-Control': 'max-age=0',
      },
      timeout: 15000,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } catch (err) {
    throw new Error(`Fetch failed: ${err.message}`);
  }
}

function parseProductsFromPage(html, categoryName) {
  const $ = cheerio.load(html);
  const products = [];

  // Amazon Best Sellers uses multiple possible selectors across their A/B tests
  const selectors = [
    '.zg-item-immersion',
    '.zg_item',
    '[data-component-type="s-search-result"]',
    '.p13n-sc-uncoverable-faceout',
  ];

  let items = $([]);
  for (const sel of selectors) {
    items = $(sel);
    if (items.length > 0) break;
  }

  items.each((i, el) => {
    const item = $(el);

    // Product name
    const name = (
      item.find('.p13n-sc-truncate-desktop-type2').text() ||
      item.find('.p13n-sc-truncated').text() ||
      item.find('[class*="truncate"]').first().text() ||
      item.find('img').attr('alt') ||
      ''
    ).trim().replace(/\s+/g, ' ');

    // Price
    const price = (
      item.find('.p13n-sc-price').text() ||
      item.find('[class*="price"]').first().text() ||
      ''
    ).trim();

    // ASIN from link
    const link = item.find('a[href*="/dp/"]').attr('href') || '';
    const asin = extractAsin(link);

    // Rank
    const rank = i + 1;

    if (name && name.length > 3) {
      products.push({ name, price, asin, rank, category: categoryName });
    }
  });

  return products;
}

async function scrapeAmazon() {
  let totalFound = 0;

  for (const cat of CATEGORIES) {
    try {
      console.log(`  Scraping Amazon Best Sellers: ${cat.name}...`);
      const html = await fetchPage(cat.url);
      const products = parseProductsFromPage(html, cat.name);

      console.log(`    Found ${products.length} products`);

      for (const p of products) {
        if (!p.name || p.name.length < 4) continue;

        // Viral score proxy: rank 1-20 = high, 21-50 = medium, 50+ = lower
        // Best sellers are inherently trending so we give them a base score
        const baseScore = Math.max(5, Math.round(75 - (p.rank * 1.2)));
        const affiliateUrl = buildAffiliateUrl(p.asin || p.name);

        const result = await db.query(
          `INSERT INTO products (name, price, platform, affiliate_url, asin, viral_score, mention_count, approved)
           VALUES ($1, $2, 'amazon', $3, $4, $5, 1, false)
           ON CONFLICT (name, platform) DO UPDATE SET
             price = COALESCE($2, products.price),
             affiliate_url = COALESCE($3, products.affiliate_url),
             asin = COALESCE($4, products.asin),
             viral_score = GREATEST(products.viral_score, $5),
             mention_count = products.mention_count + 1,
             scraped_at = NOW()
           RETURNING id`,
          [p.name, p.price || null, affiliateUrl, p.asin || null, baseScore]
        );

        await db.query(
          `INSERT INTO mentions (product_id, platform, source_url, engagement_count, post_date)
           VALUES ($1, 'amazon', $2, $3, NOW())`,
          [result.rows[0].id, cat.url, Math.max(0, 100 - p.rank * 2)]
        );

        totalFound++;
      }

      // Polite delay between categories (2-4 seconds)
      await sleep(2000 + Math.random() * 2000);
    } catch (err) {
      console.error(`  Amazon scraper error (${cat.name}):`, err.message);
      await sleep(5000); // back off on error
    }
  }

  return totalFound;
}

module.exports = { scrapeAmazon };
