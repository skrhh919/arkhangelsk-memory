const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const deriveKey = promisify(scrypt);
const workFactor = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const sessionAge = 8 * 60 * 60 * 1000;
const attemptWindow = 15 * 60 * 1000;
const cookieName = 'memory_admin';

async function hashPassword(password, salt = randomBytes(16)) {
  const hash = await deriveKey(password, salt, 64, workFactor);
  return 's2:' + salt.toString('hex') + ':' + hash.toString('hex');
}

function configureAuth({ username, passwordHash, origin, secure }) {
  const sessionOptions = { httpOnly: true, secure, sameSite: 'strict', path: '/api' };
  const sessions = new Map();
  const attempts = new Map();
  // Хеши без префикса созданы старой версией с параметрами Node.js по умолчанию.
  const modern = passwordHash?.startsWith('s2:');
  const [saltHex, hashHex] = passwordHash?.replace(/^s2:/, '').split(':') || [];
  const salt = saltHex && Buffer.from(saltHex, 'hex');
  const expected = hashHex && Buffer.from(hashHex, 'hex');

  function cookie(req) {
    return req.get('cookie')?.match(/(?:^|; *)memory_admin=([a-f0-9]{64})(?:;|$)/)?.[1];
  }

  function authenticated(req) {
    return sessions.get(cookie(req)) > Date.now();
  }

  function sameOrigin(req, res, next) {
    if (req.get('origin') !== origin) {
      return res.status(403).json({ error: 'Запрос должен быть отправлен со страницы сайта.' });
    }
    next();
  }

  function requireAdmin(req, res, next) {
    if (!authenticated(req)) {
      return res.status(401).json({ error: 'Войдите в панель управления.' });
    }
    next();
  }

  async function login(req, res) {
    if (!expected) return res.status(503).json({ error: 'Вход администратора ещё не настроен.' });
    const { login, password } = req.body || {};
    if (typeof login !== 'string' || typeof password !== 'string' || login.length > 128 || password.length > 1024) {
      return res.status(400).json({ error: 'Введите логин и пароль.' });
    }

    const now = Date.now();
    for (const [ip, entry] of attempts) {
      if (entry.until <= now) attempts.delete(ip);
    }
    const ip = req.ip;
    const attempt = attempts.get(ip) || { count: 0, until: now + attemptWindow };
    if (attempt.count >= 5 || (!attempts.has(ip) && attempts.size >= 1000)) {
      res.set('Retry-After', String(Math.ceil((attempt.until - now) / 1000)));
      return res.status(429).json({ error: 'Слишком много попыток. Попробуйте позже.' });
    }
    attempt.count++;
    attempts.set(ip, attempt);
    const actual = await deriveKey(password, salt, 64, modern ? workFactor : {});
    if (!timingSafeEqual(expected, actual) || login !== username) {
      return res.status(401).json({ error: 'Неверный логин или пароль.' });
    }

    if (attempts.get(ip) === attempt) attempts.delete(ip);
    sessions.delete(cookie(req));
    for (const [token, expires] of sessions) {
      if (expires <= now) sessions.delete(token);
    }
    const token = randomBytes(32).toString('hex');
    sessions.set(token, now + sessionAge);
    res.cookie(cookieName, token, { ...sessionOptions, maxAge: sessionAge });
    res.status(204).end();
  }

  function logout(req, res) {
    sessions.delete(cookie(req));
    res.clearCookie(cookieName, sessionOptions);
    res.status(204).end();
  }

  return { authenticated, sameOrigin, requireAdmin, login, logout };
}

module.exports = { configureAuth, hashPassword };
