require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const { scrapeTikTok } = require('./tiktok');
const { scrapeYouTube } = require('./youtube');
const { scrapeAmazon } = require('./amazon');
const { scrapeTrends } = require('./trends');

async function runAll(sources = ['tiktok', 'youtube', 'amazon', 'trends']) {
  console.log(`\n🔍 HYPE Scraper — ${new Date().toISOString()}`);
  let total = 0;

  if (sources.includes('tiktok')) {
    console.log('\n📱 TikTok Creative Center...');
    const n = await scrapeTikTok();
    console.log(`   ✓ ${n} products`);
    total += n;
  }

  if (sources.includes('youtube')) {
    console.log('\n📺 YouTube Data API...');
    const n = await scrapeYouTube();
    console.log(`   ✓ ${n} products`);
    total += n;
  }

  if (sources.includes('amazon')) {
    console.log('\n🛒 Amazon Best Sellers...');
    const n = await scrapeAmazon();
    console.log(`   ✓ ${n} products`);
    total += n;
  }

  if (sources.includes('trends')) {
    console.log('\n📈 Google Trends...');
    const n = await scrapeTrends();
    console.log(`   ✓ ${n} products`);
    total += n;
  }

  console.log(`\n✅ Done. ${total} products processed\n`);
  process.exit(0);
}

const args = process.argv.slice(2);
runAll(args.length ? args : undefined)
  .catch(err => { console.error('Fatal:', err); process.exit(1); });
