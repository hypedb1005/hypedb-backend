require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const cron = require('node-cron');

const app = express();
const PORT = process.env.PORT || 3000;

// Security
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: ['https://hypedb.co', 'https://www.hypedb.co', 'http://localhost:3000', 'http://localhost:5500'] }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Rate limiting
app.use('/api/', rateLimit({ windowMs: 15 * 60 * 1000, max: 200, standardHeaders: true }));
app.use('/api/admin/', rateLimit({ windowMs: 15 * 60 * 1000, max: 60 }));

// Static admin panel
app.use('/admin', express.static(path.join(__dirname, '../public/admin')));
app.use('/css', express.static(path.join(__dirname, '../public/css')));
app.use('/js', express.static(path.join(__dirname, '../public/js')));

// Routes
app.use('/api/products', require('./routes/products'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/scraper', require('./routes/scraper'));

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok', ts: Date.now() }));

// Admin panel entry
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/admin/index.html'));
});

// Hourly scraper cron
if (process.env.NODE_ENV === 'production') {
  cron.schedule('0 * * * *', async () => {
    console.log('⏰ Running hourly scraper...');
    try {
      const { scrapeTikTok } = require('./scrapers/tiktok');
      const { scrapeYouTube } = require('./scrapers/youtube');
      const { scrapeAmazon } = require('./scrapers/amazon');
      const { scrapeTrends } = require('./scrapers/trends');
      await scrapeTikTok();
      await scrapeYouTube();
      await scrapeAmazon();
      await scrapeTrends();
    } catch (err) {
      console.error('Cron scraper error:', err.message);
    }
  });
  console.log('⏰ Hourly scraper cron scheduled');
}

app.listen(PORT, () => {
  console.log(`🚀 HYPE API running on port ${PORT}`);
  console.log(`   Admin panel: http://localhost:${PORT}/admin`);
});
