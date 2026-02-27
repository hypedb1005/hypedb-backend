require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const { scrapeReddit } = require('./reddit');
const { scrapeTikTok } = require('./tiktok');

async function runAll() {
  console.log(`\n🔍 HYPE Scraper — ${new Date().toISOString()}`);

  console.log('\n📱 TikTok Creative Center...');
  const tt = await scrapeTikTok();
  console.log(`   Found ${tt} products`);

  console.log('\n🟠 Reddit...');
  const rd = await scrapeReddit();
  console.log(`   Found ${rd} products`);

  console.log(`\n✅ Done. Total: ${tt + rd} products processed`);
  process.exit(0);
}

runAll().catch(err => {
  console.error('Scraper failed:', err);
  process.exit(1);
});
