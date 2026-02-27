require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

const schema = `
CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  emoji TEXT,
  price TEXT,
  platform TEXT CHECK (platform IN ('tiktok', 'reddit', 'amazon')),
  affiliate_url TEXT,
  asin TEXT,
  viral_score INT DEFAULT 0,
  mention_count INT DEFAULT 0,
  total_views BIGINT DEFAULT 0,
  total_engagement BIGINT DEFAULT 0,
  velocity_multiplier NUMERIC(4,2) DEFAULT 1.0,
  approved BOOLEAN DEFAULT false,
  approved_at TIMESTAMPTZ,
  scraped_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(name, platform)
);

CREATE TABLE IF NOT EXISTS mentions (
  id SERIAL PRIMARY KEY,
  product_id INT REFERENCES products(id) ON DELETE CASCADE,
  platform TEXT,
  source_url TEXT,
  engagement_count BIGINT DEFAULT 0,
  view_count BIGINT DEFAULT 0,
  post_date TIMESTAMPTZ,
  scraped_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clicks (
  id SERIAL PRIMARY KEY,
  product_id INT REFERENCES products(id) ON DELETE CASCADE,
  clicked_at TIMESTAMPTZ DEFAULT NOW(),
  ip_hash TEXT,
  referrer TEXT
);

CREATE INDEX IF NOT EXISTS idx_products_approved ON products(approved) WHERE approved = true;
CREATE INDEX IF NOT EXISTS idx_products_viral_score ON products(viral_score DESC);
CREATE INDEX IF NOT EXISTS idx_mentions_product ON mentions(product_id);
CREATE INDEX IF NOT EXISTS idx_mentions_date ON mentions(post_date DESC);

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_products_updated_at ON products;
CREATE TRIGGER trigger_products_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
`;

async function migrate() {
  console.log('Running migrations...');
  try {
    await pool.query(schema);
    console.log('✅ Database schema ready');
  } catch (err) {
    console.error('❌ Migration failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

migrate();
