const express = require('express');
const router = express.Router();
const db = require('../lib/db');
const crypto = require('crypto');

// GET /api/products — public, approved only
router.get('/', async (req, res) => {
  try {
    const { platform, sort = 'viral_score', limit = 50, offset = 0 } = req.query;

    let where = 'WHERE approved = true';
    const params = [];

    if (platform) {
      params.push(platform);
      where += ` AND platform = $${params.length}`;
    }

    const validSorts = { viral_score: 'viral_score DESC', newest: 'created_at DESC', mentions: 'mention_count DESC' };
    const orderBy = validSorts[sort] || 'viral_score DESC';

    params.push(Number(limit) || 50, Number(offset) || 0);
    const result = await db.query(
      `SELECT id, name, emoji, price, platform, affiliate_url, viral_score, mention_count,
              total_views, total_engagement, velocity_multiplier, approved_at
       FROM products ${where}
       ORDER BY ${orderBy}
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({ products: result.rows, total: result.rows.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/products/:id
router.get('/:id', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT p.*, array_agg(m.*) as mentions
       FROM products p
       LEFT JOIN mentions m ON m.product_id = p.id
       WHERE p.id = $1 AND p.approved = true
       GROUP BY p.id`,
      [req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Not found' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/products/:id/click — track affiliate click
router.post('/:id/click', async (req, res) => {
  try {
    const ipHash = crypto.createHash('sha256')
      .update((req.ip || '') + (req.headers['user-agent'] || ''))
      .digest('hex').slice(0, 16);

    await db.query(
      'INSERT INTO clicks (product_id, ip_hash, referrer) VALUES ($1, $2, $3)',
      [req.params.id, ipHash, req.headers.referer || null]
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
