const crypto = require('crypto');
const { db } = require('./db');

function verifyTelegramInitData(initData, botToken) {
  if (!initData || typeof initData !== 'string') {
    return { ok: false, reason: 'missing_init_data' };
  }

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) {
    return { ok: false, reason: 'missing_hash' };
  }

  const authDate = Number(params.get('auth_date') || 0);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!authDate || nowSec - authDate > 86400) {
    return { ok: false, reason: 'expired_auth_date' };
  }

  if (!botToken) {
    if (process.env.ALLOW_INSECURE_DEV === 'true') {
      const rawUser = params.get('user');
      let user = null;
      try { user = rawUser ? JSON.parse(rawUser) : null; } catch {}
      return { ok: true, user, devMode: true };
    }
    return { ok: false, reason: 'bot_token_not_configured' };
  }

  const pairs = [];
  for (const [key, value] of params.entries()) {
    if (key !== 'hash') pairs.push(`${key}=${value}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const secretKey = crypto
    .createHmac('sha256', 'WebAppData')
    .update(botToken)
    .digest();

  const computedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex');

  const a = Buffer.from(computedHash, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: 'invalid_signature' };
  }

  const rawUser = params.get('user');
  let user = null;
  try {
    user = rawUser ? JSON.parse(rawUser) : null;
  } catch {
    return { ok: false, reason: 'invalid_user_json' };
  }

  if (!user || !user.id) {
    return { ok: false, reason: 'missing_user' };
  }

  return { ok: true, user, devMode: false };
}

function createTonProofChallenge(tgId, ttlMs = 5 * 60 * 1000) {
  const nonce = crypto.randomBytes(24).toString('hex');
  const expiresAt = Date.now() + ttlMs;

  db.prepare(`
    DELETE FROM ton_proof_challenges WHERE expires_at < ? OR used = 1
  `).run(Date.now());

  db.prepare(`
    INSERT INTO ton_proof_challenges (nonce, tg_id, expires_at, used)
    VALUES (?, ?, ?, 0)
  `).run(nonce, String(tgId), expiresAt);

  return { nonce, expiresAt };
}

function consumeTonProofChallenge(tgId, nonce) {
  if (!nonce || typeof nonce !== 'string') return false;

  const row = db.prepare(`
    SELECT * FROM ton_proof_challenges
    WHERE nonce = ? AND tg_id = ? AND used = 0
  `).get(nonce, String(tgId));

  if (!row) return false;
  if (Date.now() > Number(row.expires_at)) return false;

  const res = db.prepare(`
    UPDATE ton_proof_challenges SET used = 1 WHERE nonce = ? AND used = 0
  `).run(nonce);

  return res.changes === 1;
}

module.exports = {
  verifyTelegramInitData,
  createTonProofChallenge,
  consumeTonProofChallenge
};
