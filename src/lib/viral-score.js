/**
 * Viral Score Algorithm (0-100)
 * Weights: mention velocity > engagement > view count > recency
 */

function calculateViralScore(product, mentions) {
  if (!mentions || mentions.length === 0) return 0;

  const now = Date.now();
  const ONE_DAY = 86400000;
  const ONE_WEEK = ONE_DAY * 7;

  // --- Mention velocity (mentions per day, last 7 days) ---
  const recentMentions = mentions.filter(m => {
    const age = now - new Date(m.post_date).getTime();
    return age <= ONE_WEEK;
  });
  const mentionVelocity = recentMentions.length / 7; // per day

  // --- Engagement score ---
  const totalEngagement = mentions.reduce((sum, m) => sum + Number(m.engagement_count || 0), 0);
  const avgEngagement = totalEngagement / mentions.length;

  // --- View score ---
  const totalViews = mentions.reduce((sum, m) => sum + Number(m.view_count || 0), 0);

  // --- Recency bonus (more mentions in last 24h = higher bonus) ---
  const last24h = mentions.filter(m => {
    const age = now - new Date(m.post_date).getTime();
    return age <= ONE_DAY;
  }).length;
  const recencyBonus = Math.min(last24h * 5, 25); // max 25 points

  // --- Normalize each component to 0-25 ---
  const velocityScore = Math.min((mentionVelocity / 10) * 25, 25);
  const engagementScore = Math.min((avgEngagement / 1000) * 25, 25);
  const viewScore = Math.min((totalViews / 100000) * 25, 25);

  const raw = velocityScore + engagementScore + viewScore + recencyBonus;
  const score = Math.min(Math.round(raw), 100);

  // Velocity multiplier: ratio of last-24h mentions to daily average
  const dailyAvg = recentMentions.length / 7;
  const velocityMultiplier = dailyAvg > 0 ? Number((last24h / dailyAvg).toFixed(2)) : 1.0;

  return { score, velocityMultiplier, totalViews, totalEngagement };
}

module.exports = { calculateViralScore };
