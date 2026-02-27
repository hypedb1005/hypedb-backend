const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const JWT_SECRET = process.env.JWT_SECRET || 'change-me';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

// Hash is generated at startup from env var
let passwordHash = null;
async function getHash() {
  if (!passwordHash) passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10);
  return passwordHash;
}

async function verifyPassword(password) {
  const hash = await getHash();
  return bcrypt.compare(password, hash);
}

function signToken() {
  return jwt.sign({ role: 'admin' }, JWT_SECRET, { expiresIn: '24h' });
}

function requireAuth(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    jwt.verify(auth.slice(7), JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

module.exports = { verifyPassword, signToken, requireAuth };
