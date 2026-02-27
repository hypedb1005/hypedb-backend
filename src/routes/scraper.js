const express = require('express');
const router = express.Router();
const db = require('../lib/db');
const { buildAffiliateUrl } = require('../lib/affiliate');

// Internal endpoint — called by scrapers to insert discovered products
// Simple shared secret auth
function scraperAuth(req, res, next) {
  const secret = req.headers['x-scraper-secret'];
  if (secret !== process.env.SCRAPER_SECRET && process.env.NODE_ENV === 'production') {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

// POST /api/scraper/products
router.post('/products', scraperAuth, async (req, res) => {
  try {
    const { name, emoji, platform, mentions: mentionList = [] } = req.body;
    if (!name || !platform) return res.status(400).json({ error: 'name and platform required' });

    // Upsert product
    const result = await db.query(
      `INSERT INTO products (name, emoji, platform, mention_count)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (name, platform) DO UPDATE SET
         mention_count = products.mention_count + $4,
         scraped_at = NOW()
       RETURNING id, mention_count`,
      [name, emoji || null, platform, mentionList.length]
    );
    const product = result.rows[0];

    // Insert mentions
    for (const m of mentionList) {
      await db.query(
        `INSERT INTO mentions (product_id, platform, source_url, engagement_count, view_count, post_date)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT DO NOTHING`,
        [product.id, platform, m.source_url, m.engagement || 0, m.views || 0, m.post_date || new Date()]
      );
    }

    // Auto-generate affiliate URL if first time seeing this product
    if (product.mention_count <= mentionList.length) {
      await db.query(
        'UPDATE products SET affiliate_url = $2 WHERE id = $1 AND affiliate_url IS NULL',
        [product.id, buildAffiliateUrl(name)]
      );
    }

    res.json({ ok: true, product_id: product.id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
