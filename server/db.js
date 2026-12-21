const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { Pool } = require('pg');

const migrationsDir = join(__dirname, 'db/migrations');
const seedPath = join(__dirname, '../data/seed.json');

function photo(row) {
  return row.photo_src ? { src: row.photo_src, alt: row.photo_alt || '' } : null;
}

function collection(pool, table, columns, encode, decode) {
  const names = columns.join(', ');
  const params = columns.map((_, i) => `$${i + 1}`).join(', ');
  const updates = columns.slice(1).map(key => `${key} = EXCLUDED.${key}`).join(', ');
  const listSql = `SELECT ${names} FROM ${table} ORDER BY sort_order`;
  const saveSql = `INSERT INTO ${table} (${names}) VALUES (${params})
    ON CONFLICT (id) DO UPDATE SET ${updates} RETURNING ${names}`;
  const removeSql = `DELETE FROM ${table} WHERE id = $1`;

  return {
    list: async () => (await pool.query(listSql)).rows.map(decode),
    save: async record => decode((await pool.query(saveSql, encode(record))).rows[0]),
    remove: async id => { await pool.query(removeSql, [id]); },
  };
}

async function runMigrations(client) {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  const applied = new Set((await client.query('SELECT id FROM schema_migrations')).rows.map(r => r.id));
  const files = readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    await client.query(readFileSync(join(migrationsDir, file), 'utf8'));
    await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [file]);
  }
}

async function openDatabase({ databaseUrl }) {
  const pool = new Pool({ connectionString: databaseUrl });
  const places = collection(pool, 'places',
    ['id', 'name', 'lat', 'lng', 'year', 'short_desc', 'full_desc', 'photo_src', 'photo_alt'],
    p => [p.id, p.name, ...p.coords, p.year ?? null, p.shortDesc || '', p.fullDesc || '',
      p.photo?.src || null, p.photo?.alt || null],
    row => ({
      id: row.id, name: row.name, coords: [row.lat, row.lng], year: row.year,
      photo: photo(row), shortDesc: row.short_desc, fullDesc: row.full_desc,
    }));

  const people = collection(pool, 'people',
    ['id', 'name', 'years', 'role', 'text', 'full_bio', 'photo_src', 'photo_alt'],
    p => [p.id, p.name, p.years || '', p.role || '', p.text || '', p.fullBio || '',
      p.photo?.src || null, p.photo?.alt || null],
    row => ({
      id: row.id, name: row.name, years: row.years, role: row.role,
      photo: photo(row), text: row.text, fullBio: row.full_bio,
    }));

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(74829103)');
    await runMigrations(client);
    const { rows: [{ empty }] } = await client.query(
      'SELECT NOT EXISTS (SELECT 1 FROM places) AND NOT EXISTS (SELECT 1 FROM people) AS empty'
    );
    await client.query('COMMIT');
    if (empty) {
      const seed = JSON.parse(readFileSync(seedPath, 'utf8'));
      for (const place of seed.places) await places.save(place);
      for (const person of seed.people) await people.save(person);
    }
    return { places, people, ping: () => pool.query('SELECT 1'), close: () => pool.end() };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    await pool.end().catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { openDatabase };
