/**
 * server.js — лёгкий бэкенд на Express.
 *
 * Что делает и чем:
 *   • отдаёт статические файлы сайта (express.static из корня проекта),
 *     поэтому фронтенд и API живут на одном адресе http://localhost:3000
 *     и CORS не нужен;
 *   • предоставляет REST API для мест и людей, данные хранит в SQLite (db.js).
 *
 * Запуск:  node server/server.js   →   открыть http://localhost:3000
 */
const path = require('path');
const express = require('express');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, '..'); // корень проекта: index.html, css, js, assets

app.use(express.json());        // разбор JSON-тела POST-запросов
app.use(express.static(ROOT));  // раздача сайта (/, /admin.html, /css, /js, /assets)

/* safe — оборачивает обработчик в try/catch, чтобы любая ошибка превращалась
   в аккуратный JSON-ответ 500, а не «падала» молча. */
function safe(handler) {
  return (req, res) => {
    try { handler(req, res); }
    catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка сервера: ' + e.message }); }
  };
}

/* ---- МЕСТА ---- */
app.get('/api/places', safe((req, res) => res.json(db.getPlaces())));
app.post('/api/places', safe((req, res) => {
  const p = req.body || {};
  if (!p.id || !p.name) return res.status(400).json({ error: 'Нужны поля id и name' });
  res.status(201).json(db.addPlace(p));
}));
app.delete('/api/places/:id', safe((req, res) => { db.deletePlace(req.params.id); res.status(204).end(); }));

/* ---- ЛЮДИ ---- */
app.get('/api/people', safe((req, res) => res.json(db.getPeople())));
app.post('/api/people', safe((req, res) => {
  const p = req.body || {};
  if (!p.id || !p.name) return res.status(400).json({ error: 'Нужны поля id и name' });
  res.status(201).json(db.addPerson(p));
}));
app.delete('/api/people/:id', safe((req, res) => { db.deletePerson(req.params.id); res.status(204).end(); }));

app.listen(PORT, () => {
  console.log('Сервер запущен: http://localhost:' + PORT);
  console.log('Админка:        http://localhost:' + PORT + '/admin.html');
});
