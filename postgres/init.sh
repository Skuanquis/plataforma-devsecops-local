#!/bin/sh
set -e

APP_PASSWORD="$(cat /run/secrets/db_app_password)"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v app_password="$APP_PASSWORD" <<'EOSQL'
CREATE ROLE ventas_app LOGIN PASSWORD :'app_password' CONNECTION LIMIT 30;

CREATE TABLE productos (
  id SERIAL PRIMARY KEY,
  nombre VARCHAR(80) NOT NULL,
  precio NUMERIC(10, 2) NOT NULL CHECK (precio > 0),
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0)
);

CREATE TABLE pedidos (
  id SERIAL PRIMARY KEY,
  producto_id INTEGER NOT NULL REFERENCES productos (id),
  cantidad INTEGER NOT NULL CHECK (cantidad > 0),
  total NUMERIC(12, 2) NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO productos (nombre, precio, stock) VALUES
  ('Teclado mecánico', 450.00, 5000),
  ('Monitor 24 pulgadas', 1350.00, 2000),
  ('Mouse inalámbrico', 120.00, 8000),
  ('Auriculares USB', 280.00, 3000);

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO ventas_app;
GRANT SELECT, INSERT, UPDATE ON productos, pedidos TO ventas_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ventas_app;
EOSQL
