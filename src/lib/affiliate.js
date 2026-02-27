const AFFILIATE_ID = process.env.AMAZON_AFFILIATE_ID || 'hypedb-20';

/**
 * Generate Amazon affiliate URL from ASIN or search query
 */
function buildAffiliateUrl(asinOrQuery) {
  if (!asinOrQuery) return null;

  // If it looks like an ASIN (10 chars, alphanumeric)
  if (/^[A-Z0-9]{10}$/.test(asinOrQuery.toUpperCase())) {
    return `https://www.amazon.com/dp/${asinOrQuery.toUpperCase()}?tag=${AFFILIATE_ID}`;
  }

  // Otherwise build a search URL
  const query = encodeURIComponent(asinOrQuery);
  return `https://www.amazon.com/s?k=${query}&tag=${AFFILIATE_ID}`;
}

/**
 * Extract ASIN from Amazon URL
 */
function extractAsin(url) {
  if (!url) return null;
  const match = url.match(/\/dp\/([A-Z0-9]{10})/i) || url.match(/\/gp\/product\/([A-Z0-9]{10})/i);
  return match ? match[1].toUpperCase() : null;
}

module.exports = { buildAffiliateUrl, extractAsin };
