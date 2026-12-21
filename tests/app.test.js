const { after, before, describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createApp, loadConfig } = require('../server/app');
const { hashPassword } = require('../server/auth');

function createMockDb() {
  const store = {
    places: [
      {
        id: 'test-place',
        name: 'Тестовое место',
        coords: [64.54, 40.54],
        year: 1941,
        photo: null,
        shortDesc: 'Краткое описание',
        fullDesc: 'Полное описание',
      },
    ],
    people: [
      {
        id: 'test-person',
        name: 'Тестовый герой',
        years: '1900–1945',
        role: 'Моряк',
        photo: null,
        text: 'Краткая биография',
        fullBio: 'Полная биография',
      },
    ],
  };

  const makeCollection = key => ({
    list: async () => store[key],
    save: async record => {
      const idx = store[key].findIndex(item => item.id === record.id);
      if (idx >= 0) store[key][idx] = record;
      else store[key].push(record);
      return record;
    },
    remove: async id => {
      store[key] = store[key].filter(item => item.id !== id);
    },
  });

  return {
    places: makeCollection('places'),
    people: makeCollection('people'),
    ping: async () => ({ rows: [{ '?column?': 1 }] }),
    close: async () => {},
  };
}

describe('Карта памяти Архангельска — автотесты', () => {
  let server;
  let baseUrl;
  let origin;
  let adminCookie = '';
  let secretsDir;
  const adminUser = 'admin';
  const adminPass = 'super-secret-password-123';

  before(async () => {
    const passwordHash = await hashPassword(adminPass);
    secretsDir = mkdtempSync(join(tmpdir(), 'arkh-secrets-'));
    writeFileSync(join(secretsDir, 'admin_username'), adminUser + '\n');
    writeFileSync(join(secretsDir, 'admin_hash'), passwordHash + '\n');
    writeFileSync(join(secretsDir, 'db_password'), 'pg-secret-pass\n');

    const db = createMockDb();
    const app = createApp(db, {
      port: 0,
      host: '127.0.0.1',
      origin: 'http://127.0.0.1',
      secure: false,
      trustProxy: true,
      username: adminUser,
      passwordHash,
      databaseUrl: 'postgres://memory_app:pg-secret-pass@db:5432/memory',
    });

    await new Promise(resolve => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        origin = 'http://127.0.0.1';
        resolve();
      });
    });
  });

  after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    if (secretsDir) rmSync(secretsDir, { recursive: true, force: true });
  });

  it('1. GET /api/health возвращает 200 и status ok', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  });

  it('2. GET / отдаёт главную страницу и ссылку на style.css', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /css\/style\.css/);
  });

  it('3. GET /css/style.css отдаёт непустые стили', async () => {
    const res = await fetch(`${baseUrl}/css/style.css`);
    assert.equal(res.status, 200);
    const css = await res.text();
    assert.ok(css.length > 100);
  });

  it('4. GET /admin.html отдаёт страницу с формой входа', async () => {
    const res = await fetch(`${baseUrl}/admin.html`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /id="gate-form"/);
  });

  it('5. GET /api/places и /api/people возвращают списки записей', async () => {
    const placesRes = await fetch(`${baseUrl}/api/places`);
    const peopleRes = await fetch(`${baseUrl}/api/people`);
    assert.equal(placesRes.status, 200);
    assert.equal(peopleRes.status, 200);
    const places = await placesRes.json();
    const people = await peopleRes.json();
    assert.ok(Array.isArray(places) && places.length > 0);
    assert.ok(Array.isArray(people) && people.length > 0);
  });

  it('6. POST /api/places без авторизации возвращает 401', async () => {
    const res = await fetch(`${baseUrl}/api/places`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ id: 'x', name: 'X', coords: [64.5, 40.5] }),
    });
    assert.equal(res.status, 401);
  });

  it('7. POST /api/auth/login с неверным паролем возвращает 401', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ login: adminUser, password: 'wrong-password-123' }),
    });
    assert.equal(res.status, 401);
  });

  it('8. POST /api/auth/login с верным паролем выдаёт cookie memory_admin', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ login: adminUser, password: adminPass }),
    });
    assert.equal(res.status, 204);
    const setCookie = res.headers.get('set-cookie');
    assert.ok(setCookie && setCookie.includes('memory_admin='));
    adminCookie = setCookie.split(';')[0];
  });

  it('9. Авторизованный POST и DELETE /api/places работают корректно', async () => {
    const createRes = await fetch(`${baseUrl}/api/places`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: origin,
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        id: 'new-place',
        name: 'Новое место',
        coords: [64.55, 40.55],
        year: 1942,
      }),
    });
    assert.equal(createRes.status, 201);

    const delRes = await fetch(`${baseUrl}/api/places/new-place`, {
      method: 'DELETE',
      headers: { Origin: origin, Cookie: adminCookie },
    });
    assert.equal(delRes.status, 204);
  });

  it('10. POST /api/places с невалидными координатами возвращает 400', async () => {
    const res = await fetch(`${baseUrl}/api/places`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: origin,
        Cookie: adminCookie,
      },
      body: JSON.stringify({ id: 'bad', name: 'Bad', coords: [999, 40] }),
    });
    assert.equal(res.status, 400);
  });

  it('11. Защита CSRF (чужой Origin -> 403) и чтение *_FILE секретов в loadConfig', async () => {
    const csrfRes = await fetch(`${baseUrl}/api/places`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
        Cookie: adminCookie,
      },
      body: JSON.stringify({ id: 'x', name: 'X', coords: [64.5, 40.5] }),
    });
    assert.equal(csrfRes.status, 403);

    const cfg = loadConfig({
      NODE_ENV: 'production',
      PORT: '3000',
      PUBLIC_ORIGIN: 'http://192.168.0.33',
      TRUST_PROXY: '1',
      DB_HOST: 'db',
      DB_PORT: '5432',
      DB_NAME: 'memory',
      DB_USER: 'memory_app',
      DB_PASSWORD_FILE: join(secretsDir, 'db_password'),
      ADMIN_USERNAME_FILE: join(secretsDir, 'admin_username'),
      ADMIN_PASSWORD_HASH_FILE: join(secretsDir, 'admin_hash'),
    });
    assert.equal(cfg.username, adminUser);
    assert.match(cfg.databaseUrl, /^postgres:\/\/memory_app:pg-secret-pass@db:5432\/memory$/);
  });
});
