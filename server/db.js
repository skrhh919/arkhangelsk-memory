/**
 * db.js — слой базы данных SQLite (через better-sqlite3).
 *
 * Что делает и чем:
 *   • открывает/создаёт файл server/data.db;
 *   • создаёт таблицы places и people, если их нет;
 *   • при пустой базе заполняет их «семенами» из ../js/data.js (require);
 *   • экспортирует простые функции CRUD, которыми пользуется server.js.
 * Координаты места хранятся в столбцах lat/lng, фото — в photo_src/photo_alt;
 * наружу (в API) объекты отдаются в том же формате, что и в data.js.
 */
const path = require('path');
const Database = require('better-sqlite3');
const seed = require('../js/data.js'); // { PLACES, PEOPLE, TIMELINE }

/* Открываем файл БД рядом с этим модулем (server/data.db). */
const db = new Database(path.join(__dirname, 'data.db'));
db.pragma('journal_mode = WAL');

/* ---- Схема: две таблицы с текстовым первичным ключом id ---- */
db.exec(`
  CREATE TABLE IF NOT EXISTS places (
    id        TEXT PRIMARY KEY,
    name      TEXT NOT NULL,
    lat       REAL,
    lng       REAL,
    photo_src TEXT,
    photo_alt TEXT,
    shortDesc TEXT,
    fullDesc  TEXT,
    year      INTEGER
  );
  CREATE TABLE IF NOT EXISTS people (
    id        TEXT PRIMARY KEY,
    name      TEXT NOT NULL,
    years     TEXT,
    role      TEXT,
    photo_src TEXT,
    photo_alt TEXT,
    text      TEXT,
    fullBio   TEXT
  );
`);

/* ---- Преобразования: строка БД ↔ объект API ---- */
function rowToPlace(r) {
  return {
    id: r.id, name: r.name, coords: [r.lat, r.lng],
    photo: r.photo_src ? { src: r.photo_src, alt: r.photo_alt || '' } : null,
    shortDesc: r.shortDesc || '', fullDesc: r.fullDesc || '', year: r.year,
  };
}
function placeToRow(p) {
  const c = Array.isArray(p.coords) ? p.coords : [null, null];
  return {
    id: p.id, name: p.name, lat: c[0], lng: c[1],
    photo_src: p.photo && p.photo.src ? p.photo.src : null,
    photo_alt: p.photo && p.photo.alt ? p.photo.alt : null,
    shortDesc: p.shortDesc || '', fullDesc: p.fullDesc || '', year: p.year || null,
  };
}
function rowToPerson(r) {
  return {
    id: r.id, name: r.name, years: r.years || '', role: r.role || '',
    photo: r.photo_src ? { src: r.photo_src, alt: r.photo_alt || '' } : null,
    text: r.text || '', fullBio: r.fullBio || '',
  };
}
function personToRow(p) {
  return {
    id: p.id, name: p.name, years: p.years || '', role: p.role || '',
    photo_src: p.photo && p.photo.src ? p.photo.src : null,
    photo_alt: p.photo && p.photo.alt ? p.photo.alt : null,
    text: p.text || '', fullBio: p.fullBio || '',
  };
}

/* ---- Подготовленные запросы ---- */
const insPlace = db.prepare(`INSERT OR REPLACE INTO places
  (id,name,lat,lng,photo_src,photo_alt,shortDesc,fullDesc,year)
  VALUES (@id,@name,@lat,@lng,@photo_src,@photo_alt,@shortDesc,@fullDesc,@year)`);
const insPerson = db.prepare(`INSERT OR REPLACE INTO people
  (id,name,years,role,photo_src,photo_alt,text,fullBio)
  VALUES (@id,@name,@years,@role,@photo_src,@photo_alt,@text,@fullBio)`);

/* ---- Заполнение семенами при первом запуске (если таблица пустая) ---- */
function seedIfEmpty() {
  if (db.prepare('SELECT COUNT(*) AS c FROM places').get().c === 0 && Array.isArray(seed.PLACES)) {
    const tx = db.transaction((rows) => rows.forEach((r) => insPlace.run(placeToRow(r))));
    tx(seed.PLACES);
    console.log('БД: засеяно мест —', seed.PLACES.length);
  }
  if (db.prepare('SELECT COUNT(*) AS c FROM people').get().c === 0 && Array.isArray(seed.PEOPLE)) {
    const tx = db.transaction((rows) => rows.forEach((r) => insPerson.run(personToRow(r))));
    tx(seed.PEOPLE);
    console.log('БД: засеяно людей —', seed.PEOPLE.length);
  }
}
seedIfEmpty();

/* ---- Публичные функции CRUD ---- */
module.exports = {
  getPlaces:  () => db.prepare('SELECT * FROM places').all().map(rowToPlace),
  addPlace:   (p) => { insPlace.run(placeToRow(p)); return rowToPlace(db.prepare('SELECT * FROM places WHERE id=?').get(p.id)); },
  deletePlace: (id) => db.prepare('DELETE FROM places WHERE id=?').run(id).changes,

  getPeople:  () => db.prepare('SELECT * FROM people').all().map(rowToPerson),
  addPerson:  (p) => { insPerson.run(personToRow(p)); return rowToPerson(db.prepare('SELECT * FROM people WHERE id=?').get(p.id)); },
  deletePerson: (id) => db.prepare('DELETE FROM people WHERE id=?').run(id).changes,
};
