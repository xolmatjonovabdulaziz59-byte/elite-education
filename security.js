// ELITE EDUCATION — login urinishlarini cheklash (IP + foydalanuvchi nomi bo'yicha)
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_PER_USER = 5;
const MAX_FAILED_PER_IP = 40;

const buckets = new Map();

function now() { return Date.now(); }

function clientIp(req) {
  const raw = (req && (req.ip || (req.socket && req.socket.remoteAddress))) || 'unknown';
  return String(raw).replace(/^::ffff:/, '').slice(0, 64);
}

function bucket(key) {
  let b = buckets.get(key);
  if (!b || now() - b.firstAt > WINDOW_MS) {
    b = { count: 0, firstAt: now(), blockedUntil: 0 };
    buckets.set(key, b);
  }
  return b;
}

function prune() {
  const t = now();
  if (buckets.size < 500) return;
  for (const [k, b] of buckets) {
    if (t - b.firstAt > WINDOW_MS && b.blockedUntil < t) buckets.delete(k);
  }
}

function keyFor(req, username) {
  return clientIp(req) + '|' + String(username || '').trim().toLowerCase();
}

function ipKey(req) {
  return 'ip:' + clientIp(req);
}

// Login oldidan chaqiriladi: bloklangan bo'lsa qolgan vaqt (soniyada) qaytariladi
function loginBlockSeconds(req, username) {
  const t = now();
  const bUser = buckets.get(keyFor(req, username));
  const bIp = buckets.get(ipKey(req));
  const until = Math.max(bUser ? bUser.blockedUntil : 0, bIp ? bIp.blockedUntil : 0);
  return until > t ? Math.ceil((until - t) / 1000) : 0;
}

function recordFailedLogin(req, username) {
  const t = now();
  for (const key of [keyFor(req, username), ipKey(req)]) {
    const b = bucket(key);
    b.count += 1;
    if (key.startsWith('ip:') ? b.count >= MAX_FAILED_PER_IP : b.count >= MAX_FAILED_PER_USER) {
      b.blockedUntil = t + WINDOW_MS;
      b.count = 0;
      b.firstAt = t;
    }
  }
  prune();
}

function resetLoginFailures(req, username) {
  buckets.delete(keyFor(req, username));
}

module.exports = {
  loginBlockSeconds,
  recordFailedLogin,
  resetLoginFailures,
  MAX_FAILED_PER_USER,
  WINDOW_MS,
};
