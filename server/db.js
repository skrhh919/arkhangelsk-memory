const { DatabaseSync } = require('node:sqlite');
const { readFileSync, mkdirSync } = require('node:fs');
const { dirname, join } = require('node:path');

const dataDir = join(__dirname, '../data');

function photo(row) {
  return row.photo_src ? { src: row.photo_src, alt: row.photo_alt || '' } : null;
}

// Названия таблиц и столбцов задаются в коде. Данные из форм передаются параметрами.
function collection(db, table, columns, encode, decode) {
  const names = columns.join(', ');
  const values = columns.map(() => '?').join(', ');
  const updates = columns.slice(1).map(key => `${key} = excluded.${key}`).join(', ');
  const list = db.prepare(`SELECT ${names} FROM ${table} ORDER BY sort_order`);
  const save = db.prepare(`INSERT INTO ${table} (${names}) VALUES (${values})
    ON CONFLICT (id) DO UPDATE SET ${updates} RETURNING ${names}`);
  const remove = db.prepare(`DELETE FROM ${table} WHERE id = ?`);

  return {
    list: () => list.all().map(decode),
    save: record => decode(save.get(...encode(record))),
    remove: id => remove.run(id),
  };
}

function openDatabase({ filename = join(dataDir, 'memory.db') } = {}) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  try {
    db.exec('PRAGMA busy_timeout = 5000; BEGIN IMMEDIATE');
    // Заполняем только новую базу. Удалённые через админку записи не возвращаются.
    const empty = !db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' LIMIT 1").get();
    if (empty) db.exec(readFileSync(join(dataDir, 'schema.sql'), 'utf8'));

    const places = collection(db, 'places',
      ['id', 'name', 'lat', 'lng', 'year', 'short_desc', 'full_desc', 'photo_src', 'photo_alt'],
      p => [p.id, p.name, ...p.coords, p.year ?? null, p.shortDesc || '', p.fullDesc || '',
        p.photo?.src || null, p.photo?.alt || null],
      row => ({
        id: row.id, name: row.name, coords: [row.lat, row.lng], year: row.year,
        photo: photo(row), shortDesc: row.short_desc, fullDesc: row.full_desc,
      }));

    const people = collection(db, 'people',
      ['id', 'name', 'years', 'role', 'text', 'full_bio', 'photo_src', 'photo_alt'],
      p => [p.id, p.name, p.years || '', p.role || '', p.text || '', p.fullBio || '',
        p.photo?.src || null, p.photo?.alt || null],
      row => ({
        id: row.id, name: row.name, years: row.years, role: row.role,
        photo: photo(row), text: row.text, fullBio: row.full_bio,
      }));

    if (empty) {
      const seed = require('../data/seed.json');
      seed.places.forEach(places.save);
      seed.people.forEach(people.save);
    }
    db.exec('COMMIT');
    return { places, people, ping: () => db.exec('SELECT 1'), close: () => db.close() };
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
    throw error;
  }
}

module.exports = { openDatabase };
