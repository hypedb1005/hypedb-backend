const express = require('express');
const router = express.Router();
const db = require('../lib/db');
const { verifyPassword, signToken, requireAuth } = require('../lib/auth');
const { buildAffiliateUrl } = require('../lib/affiliate');
const { calculateViralScore } = require('../lib/viral-score');

// POST /api/admin/login
router.post('/login', async (req, res) => {
  const { password } = req.body;
  if (!password) return res.status(400).json({ error: 'Password required' });
  const ok = await verifyPassword(password);
  if (!ok) return res.status(401).json({ error: 'Wrong password' });
  res.json({ token: signToken() });
});

// All routes below require auth
router.use(requireAuth);

// GET /api/admin/products/pending
router.get('/products/pending', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT p.*, COUNT(m.id) as mention_count_live
       FROM products p
       LEFT JOIN mentions m ON m.product_id = p.id
       WHERE p.approved = false
       GROUP BY p.id
       ORDER BY p.viral_score DESC, p.created_at DESC`
    );
    res.json({ products: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/admin/products — all products
router.get('/products', async (req, res) => {
  try {
    const { approved, limit = 100, offset = 0 } = req.query;
    let where = '';
    const params = [Number(limit), Number(offset)];
    if (approved !== undefined) {
      params.push(approved === 'true');
      where = `WHERE approved = $${params.length}`;
    }
    const result = await db.query(
      `SELECT * FROM products ${where} ORDER BY viral_score DESC LIMIT $1 OFFSET $2`,
      params
    );
    res.json({ products: result.rows });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/admin/products/:id/approve
router.post('/products/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;

    // Auto-generate affiliate URL if missing
    const prod = await db.query('SELECT * FROM products WHERE id = $1', [id]);
    if (!prod.rows[0]) return res.status(404).json({ error: 'Not found' });

    let { affiliate_url, asin, name } = prod.rows[0];
    if (!affiliate_url) {
      affiliate_url = buildAffiliateUrl(asin || name);
    }

    await db.query(
      `UPDATE products SET approved = true, approved_at = NOW(), affiliate_url = COALESCE($2, affiliate_url)
       WHERE id = $1`,
      [id, affiliate_url]
    );
    res.json({ ok: true, affiliate_url });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/admin/products/:id/reject
router.post('/products/:id/reject', async (req, res) => {
  try {
    await db.query('DELETE FROM products WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// PUT /api/admin/products/:id — edit product
router.put('/products/:id', async (req, res) => {
  try {
    const { name, emoji, price, platform, affiliate_url, asin, viral_score } = req.body;
    const result = await db.query(
      `UPDATE products SET
        name = COALESCE($2, name),
        emoji = COALESCE($3, emoji),
        price = COALESCE($4, price),
        platform = COALESCE($5, platform),
        affiliate_url = COALESCE($6, affiliate_url),
        asin = COALESCE($7, asin),
        viral_score = COALESCE($8, viral_score)
       WHERE id = $1 RETURNING *`,
      [req.params.id, name, emoji, price, platform, affiliate_url, asin, viral_score]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/admin/stats
router.get('/stats', async (req, res) => {
  try {
    const [products, clicks, pending, topProducts] = await Promise.all([
      db.query('SELECT COUNT(*) as total, COUNT(*) FILTER (WHERE approved) as approved FROM products'),
      db.query('SELECT COUNT(*) as total FROM clicks'),
      db.query('SELECT COUNT(*) as total FROM products WHERE approved = false'),
      db.query('SELECT name, viral_score, mention_count, affiliate_url FROM products WHERE approved = true ORDER BY viral_score DESC LIMIT 5'),
    ]);

    res.json({
      products: products.rows[0],
      clicks: clicks.rows[0].total,
      pending: pending.rows[0].total,
      topProducts: topProducts.rows,
    });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/admin/rescore — recalculate viral scores for all products
router.post('/rescore', async (req, res) => {
  try {
    const products = await db.query('SELECT id FROM products');
    let updated = 0;
    for (const p of products.rows) {
      const mentions = await db.query('SELECT * FROM mentions WHERE product_id = $1', [p.id]);
      const { score, velocityMultiplier, totalViews, totalEngagement } = calculateViralScore(p, mentions.rows);
      await db.query(
        'UPDATE products SET viral_score=$2, velocity_multiplier=$3, total_views=$4, total_engagement=$5 WHERE id=$1',
        [p.id, score, velocityMultiplier, totalViews, totalEngagement]
      );
      updated++;
    }
    res.json({ ok: true, updated });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
