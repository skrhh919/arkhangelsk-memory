CREATE TABLE places (
  sort_order INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE CHECK (length(trim(id)) > 0),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  lat DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  year INTEGER CHECK (year BETWEEN 1 AND 9999),
  short_desc TEXT NOT NULL DEFAULT '',
  full_desc TEXT NOT NULL DEFAULT '',
  photo_src TEXT,
  photo_alt TEXT
);

CREATE TABLE people (
  sort_order INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE CHECK (length(trim(id)) > 0),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  years TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  full_bio TEXT NOT NULL DEFAULT '',
  photo_src TEXT,
  photo_alt TEXT
);
