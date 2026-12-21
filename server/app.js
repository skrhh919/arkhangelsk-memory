const { readFileSync } = require('node:fs');
const path = require('node:path');
const express = require('express');
const { configureAuth } = require('./auth');
const { openDatabase } = require('./db');

function loadConfig(env = process.env) {
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Укажите допустимый PORT.');
  const host = env.HOST || '0.0.0.0';
  const trustProxy = env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true';
  const origin = env.PUBLIC_ORIGIN || `http://localhost:${port}`;
  const url = new URL(origin);
  if (!['http:', 'https:'].includes(url.protocol) || origin !== url.origin) {
    throw new Error('PUBLIC_ORIGIN должен содержать только схему, домен и при необходимости порт.');
  }

  function setting(name) {
    const file = env[name + '_FILE'];
    if (!file) return env[name];
    if (env[name]) throw new Error(`Задайте только ${name} или ${name}_FILE.`);
    const value = readFileSync(file, 'utf8').trimEnd();
    if (!value) throw new Error('Пустой файл ' + name + '_FILE.');
    return value;
  }

  let databaseUrl = setting('DATABASE_URL');
  if (!databaseUrl && env.DB_HOST) {
    const dbUser = encodeURIComponent(setting('DB_USER') || 'memory_app');
    const dbPass = encodeURIComponent(setting('DB_PASSWORD') || '');
    const dbPort = env.DB_PORT || '5432';
    const dbName = encodeURIComponent(env.DB_NAME || 'memory');
    databaseUrl = `postgres://${dbUser}:${dbPass}@${env.DB_HOST}:${dbPort}/${dbName}`;
  }
  if (!databaseUrl) throw new Error('Укажите DATABASE_URL, DATABASE_URL_FILE или DB_HOST.');
  const username = setting('ADMIN_USERNAME');
  const passwordHash = setting('ADMIN_PASSWORD_HASH');
  const secure = url.protocol === 'https:';
  if (env.NODE_ENV === 'production' && (!username || !passwordHash)) {
    throw new Error('Для публикации настройте ADMIN_USERNAME и ADMIN_PASSWORD_HASH.');
  }
  if (env.NODE_ENV === 'production' && !secure) {
    console.warn('Внимание: приложение запущено в production по HTTP. Для админки используйте SSH-туннель или HTTPS.');
  }
  if (Boolean(username) !== Boolean(passwordHash) || (username && !username.trim())
      || (passwordHash && !/^(?:s2:)?[a-f0-9]{32}:[a-f0-9]{128}$/.test(passwordHash))) {
    throw new Error('Настройте ADMIN_USERNAME и корректный ADMIN_PASSWORD_HASH.');
  }
  return { port, host, origin, secure, trustProxy, username, passwordHash, databaseUrl };
}

function validRecord(body, collection) {
  if (!body || typeof body.id !== 'string' || !body.id.trim() || typeof body.name !== 'string'
      || !body.name.trim() || body.id.length > 200 || body.name.length > 500) return false;
  const place = collection === 'places';
  const fields = place ? ['shortDesc', 'fullDesc'] : ['years', 'role', 'text', 'fullBio'];
  if (fields.some(field => body[field] != null && typeof body[field] !== 'string')) return false;
  if (body.photo != null && (typeof body.photo.src !== 'string'
      || (body.photo.alt != null && typeof body.photo.alt !== 'string'))) return false;
  if (!place) return true;
  const coords = body.coords;
  return Array.isArray(coords) && coords.length === 2 && coords.every(Number.isFinite)
    && Math.abs(coords[0]) <= 90 && Math.abs(coords[1]) <= 180
    && (body.year == null || (Number.isInteger(body.year) && body.year >= 1 && body.year <= 9999));
}

function createApp(db, config) {
  const app = express();
  const auth = configureAuth(config);
  const json = express.json({ limit: '100kb' });
  const handle = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  if (config.trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const api = express.Router();
  app.use('/api', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.get('/health', handle(async (req, res) => {
    await db.ping();
    res.json({ status: 'ok' });
  }));
  api.get('/auth/session', (req, res) => res.json({ authenticated: auth.authenticated(req) }));
  api.post('/auth/login', auth.sameOrigin, json, handle((req, res) => auth.login(req, res)));
  api.post('/auth/logout', auth.sameOrigin, auth.logout);

  for (const key of ['places', 'people']) {
    const route = '/' + key;
    api.get(route, handle(async (req, res) => res.json(await db[key].list())));
    api.post(route, auth.sameOrigin, auth.requireAdmin, json, handle(async (req, res) => {
      if (!validRecord(req.body, key)) return res.status(400).json({ error: 'Проверьте поля записи.' });
      res.status(201).json(await db[key].save(req.body));
    }));
    api.delete(route + '/:id', auth.sameOrigin, auth.requireAdmin, handle(async (req, res) => {
      await db[key].remove(req.params.id);
      res.status(204).end();
    }));
  }
  api.use((req, res) => res.status(404).json({ error: 'Маршрут не найден.' }));

  const staticOptions = { index: false, redirect: false };
  app.get('/vendor/jquery.min.js', (req, res) => res.sendFile(require.resolve('jquery/dist/jquery.min.js')));
  app.use('/vendor/leaflet', express.static(path.dirname(require.resolve('leaflet')), staticOptions));
  app.use('/vendor/slick', express.static(path.dirname(require.resolve('slick-carousel')), staticOptions));
  app.use(express.static(path.join(__dirname, '../public'), { redirect: false }));

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.status === 400 || error.status === 413) {
      return res.status(error.status).json({ error: 'Некорректное тело запроса.' });
    }
    if (error.status === 404) return res.sendStatus(404);
    console.error('Ошибка запроса', error.code || error.name);
    res.status(500).json({ error: 'Ошибка сервера.' });
  });
  return app;
}

if (require.main === module) {
  (async () => {
    const config = loadConfig();
    const db = await openDatabase(config);
    const server = createApp(db, config).listen(config.port, config.host, () => {
      console.log('Сайт доступен по адресу', config.origin);
    });
    server.once('close', () => { db.close().catch(console.error); });
    server.once('error', error => {
      db.close().catch(console.error);
      console.error('Ошибка HTTP-сервера', error.code);
      process.exitCode = 1;
    });
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
  })().catch(error => {
    console.error('Ошибка запуска.', error.message);
    process.exitCode = 1;
  });
}

module.exports = { createApp, loadConfig };
