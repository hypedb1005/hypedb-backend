/**
 * HYPE Viral Score Algorithm — v2
 *
 * Score = 0–100, combining 4 signals:
 *
 *   TikTok Views     → 30 points max  (raw social virality)
 *   YouTube Views    → 25 points max  (review/purchase intent)
 *   Google Trends    → 25 points max  (search spike = real demand)
 *   Amazon Rank      → 20 points max  (already selling = validated)
 *
 * Velocity multiplier: ratio of last-24h mentions vs 7-day daily average.
 * A product accelerating = multiplier > 1. Displayed on frontend as "🔥 trending".
 */

// ─── Individual signal scorers ─────────────────────────────────────────────

function scoreTikTok(views) {
  // 0 views = 0, 1B+ views = 30
  if (!views || views <= 0) return 0;
  return Math.min(30, Math.round(30 * Math.log10(views + 1) / Math.log10(1_000_000_000)));
}

function scoreYouTube(views, engagement) {
  if (!views || views <= 0) return 0;
  const viewScore = Math.min(20, Math.round(20 * Math.log10(views + 1) / Math.log10(100_000_000)));
  // Engagement bonus: like+comment ratio to views
  const engagementRate = views > 0 ? (engagement || 0) / views : 0;
  const engBonus = Math.min(5, Math.round(engagementRate * 500)); // 1% engagement = 5 pts
  return Math.min(25, viewScore + engBonus);
}

function scoreGoogleTrends(trendsValue, isBreakout = false) {
  // trendsValue: 0-100 from Google, or 9999 for Breakout
  if (isBreakout) return 25;
  if (!trendsValue || trendsValue <= 0) return 0;
  return Math.min(25, Math.round(trendsValue * 0.25));
}

function scoreAmazon(bestSellerRank) {
  // Rank 1 = 20 pts, rank 100 = ~1 pt, no rank = 0
  if (!bestSellerRank || bestSellerRank <= 0) return 0;
  return Math.max(0, Math.round(20 - (bestSellerRank * 0.19)));
}

// ─── Main scorer ────────────────────────────────────────────────────────────

function calculateViralScore(product, mentions = []) {
  const now = Date.now();
  const ONE_DAY = 86400000;
  const ONE_WEEK = ONE_DAY * 7;

  // Aggregate signals from mentions by platform
  let tiktokViews = 0, ytViews = 0, ytEngagement = 0, trendsValue = 0, amazonRank = Infinity;
  let trendsBreakout = false;

  for (const m of mentions) {
    const views = Number(m.view_count || 0);
    const eng = Number(m.engagement_count || 0);

    if (m.platform === 'tiktok') {
      tiktokViews += views;
    } else if (m.platform === 'youtube') {
      ytViews += views;
      ytEngagement += eng;
    } else if (m.platform === 'amazon') {
      // engagement_count doubles as rank proxy for amazon
      const rank = eng > 0 ? eng : 999;
      if (rank < amazonRank) amazonRank = rank;
    }

    // Google Trends data is stored as view_count
    if (m.source_url && m.source_url.includes('trends.google.com')) {
      if (views === 9999) trendsBreakout = true;
      else trendsValue = Math.max(trendsValue, views);
    }
  }

  // Also read product-level fields
  tiktokViews = Math.max(tiktokViews, Number(product.total_views || 0));

  const tt = scoreTikTok(tiktokViews);
  const yt = scoreYouTube(ytViews, ytEngagement);
  const tr = scoreGoogleTrends(trendsValue, trendsBreakout);
  const amz = amazonRank === Infinity ? 0 : scoreAmazon(amazonRank);

  const score = Math.min(100, tt + yt + tr + amz);

  // ── Velocity multiplier ──
  const recentMentions = mentions.filter(m => (now - new Date(m.post_date).getTime()) <= ONE_DAY).length;
  const weekMentions = mentions.filter(m => (now - new Date(m.post_date).getTime()) <= ONE_WEEK).length;
  const dailyAvg = weekMentions / 7;
  const velocityMultiplier = dailyAvg > 0 ? Number(Math.min(9.99, recentMentions / dailyAvg).toFixed(2)) : 1.0;

  // ── Totals ──
  const totalViews = tiktokViews + ytViews;
  const totalEngagement = ytEngagement + mentions.reduce((s, m) => s + Number(m.engagement_count || 0), 0);

  return {
    score,
    velocityMultiplier,
    totalViews,
    totalEngagement,
    breakdown: { tiktok: tt, youtube: yt, trends: tr, amazon: amz }, // useful for debugging
  };
}

module.exports = { calculateViralScore, scoreTikTok, scoreYouTube, scoreGoogleTrends, scoreAmazon };
