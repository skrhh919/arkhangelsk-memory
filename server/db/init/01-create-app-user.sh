#!/bin/sh
set -eu

DB_PASSWORD="$(tr -d '\r\n' < /run/secrets/db_password)"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'memory_app') THEN
      CREATE ROLE memory_app WITH LOGIN PASSWORD '${DB_PASSWORD}';
    END IF;
  END
  \$\$;
  GRANT ALL PRIVILEGES ON DATABASE ${POSTGRES_DB} TO memory_app;
  GRANT ALL ON SCHEMA public TO memory_app;
EOSQL
