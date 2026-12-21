// CMS sign-in: one password (CMS_ADMIN_PASSWORD) and a signed session cookie (CMS_SESSION_SECRET).
// The cookie signature covers the password, so changing the password signs everyone out.
const crypto = require('crypto');
const { query } = require('./db');

const COOKIE = 'cms_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const MIN_PASSWORD = 12;
const MIN_SECRET = 32;

// What is missing before the CMS can unlock, as sentences for the sign-in page.
function configProblems() {
  const problems = [];
  const password = process.env.CMS_ADMIN_PASSWORD || '';
  const secret = process.env.CMS_SESSION_SECRET || '';
  if (!password) problems.push('CMS_ADMIN_PASSWORD is not set.');
  else if (password.length < MIN_PASSWORD) problems.push(`CMS_ADMIN_PASSWORD must be at least ${MIN_PASSWORD} characters.`);
  if (!secret) problems.push('CMS_SESSION_SECRET is not set.');
  else if (secret.length < MIN_SECRET) problems.push(`CMS_SESSION_SECRET must be at least ${MIN_SECRET} characters.`);
  if (!process.env.DATABASE_URL) problems.push('DATABASE_URL is not set.');
  return problems;
}

const isConfigured = () => configProblems().length === 0;

const sha256 = (text) => crypto.createHash('sha256').update(String(text)).digest();
const sameText = (a, b) => crypto.timingSafeEqual(sha256(a), sha256(b));

const sign = (expires) => crypto.createHmac('sha256', process.env.CMS_SESSION_SECRET)
  .update(`${expires}.${sha256(process.env.CMS_ADMIN_PASSWORD).toString('hex')}`)
  .digest('hex');

function readCookie(req) {
  const found = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  return found ? decodeURIComponent(found.slice(COOKIE.length + 1)) : '';
}

function hasValidSession(req) {
  if (!isConfigured()) return false;
  const [expires, signature = ''] = readCookie(req).split('.');
  if (!expires || !/^\d+$/.test(expires)) return false;
  return sameText(signature, sign(expires)) && Number(expires) > Date.now();
}

function startSession(res) {
  const expires = String(Date.now() + SESSION_MS);
  res.cookie(COOKIE, `${expires}.${sign(expires)}`, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/admin',
    maxAge: SESSION_MS,
  });
}

const endSession = (res) => res.clearCookie(COOKIE, { path: '/admin' });

const checkPassword = (password) => sameText(password || '', process.env.CMS_ADMIN_PASSWORD);

const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();

async function isLockedOut(ip) {
  const { rows } = await query(
    `SELECT 1 FROM login_attempts
     WHERE ip = $1 AND failures >= $2 AND first_failed_at > NOW() - make_interval(mins => $3)`,
    [ip, MAX_FAILURES, LOCK_MINUTES],
  );
  return rows.length > 0;
}

const recordFailure = (ip) => query(
  `INSERT INTO login_attempts (ip, failures, first_failed_at) VALUES ($1, 1, NOW())
   ON CONFLICT (ip) DO UPDATE SET
     failures = CASE WHEN login_attempts.first_failed_at > NOW() - make_interval(mins => $2)
                     THEN login_attempts.failures + 1 ELSE 1 END,
     first_failed_at = CASE WHEN login_attempts.first_failed_at > NOW() - make_interval(mins => $2)
                     THEN login_attempts.first_failed_at ELSE NOW() END`,
  [ip, LOCK_MINUTES],
);

const clearFailures = (ip) => query('DELETE FROM login_attempts WHERE ip = $1', [ip]);

module.exports = {
  LOCK_MINUTES,
  configProblems,
  isConfigured,
  hasValidSession,
  startSession,
  endSession,
  checkPassword,
  clientIp,
  isLockedOut,
  recordFailure,
  clearFailures,
};
