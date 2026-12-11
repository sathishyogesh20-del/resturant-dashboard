-- Restaurant ordering dashboard - PostgreSQL schema.
-- Safe to run many times (IF NOT EXISTS). The server runs this automatically
-- on start, so you do NOT have to paste it anywhere. You may also run it by
-- hand in the Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS tables (
  id SERIAL PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE CHECK (number BETWEEN 1 AND 10),
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'occupied'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  table_id INTEGER NOT NULL REFERENCES tables(id),
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed'))
);
-- A table can never have two active sessions, even under heavy concurrency
CREATE UNIQUE INDEX IF NOT EXISTS one_active_session_per_table
  ON sessions (table_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS menu_items (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  price DOUBLE PRECISION NOT NULL CHECK (price >= 0),
  image TEXT NOT NULL DEFAULT '',
  prep_minutes INTEGER NOT NULL DEFAULT 10 CHECK (prep_minutes >= 1),
  available INTEGER NOT NULL DEFAULT 1 CHECK (available IN (0, 1)),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'preparing', 'ready', 'served')),
  note TEXT NOT NULL DEFAULT '',
  placed_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ,
  preparing_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ,
  served_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS orders_session_idx ON orders (session_id);

CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id INTEGER REFERENCES menu_items(id) ON DELETE SET NULL,
  name_snapshot TEXT NOT NULL,
  price_snapshot DOUBLE PRECISION NOT NULL,
  prep_minutes_snapshot INTEGER NOT NULL DEFAULT 10,
  quantity INTEGER NOT NULL CHECK (quantity >= 1)
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);

CREATE SEQUENCE IF NOT EXISTS invoice_seq;

CREATE TABLE IF NOT EXISTS invoices (
  id SERIAL PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  session_id TEXT NOT NULL UNIQUE REFERENCES sessions(id),
  table_number INTEGER NOT NULL,
  subtotal DOUBLE PRECISION NOT NULL,
  tax DOUBLE PRECISION NOT NULL,
  tax_percent DOUBLE PRECISION NOT NULL DEFAULT 5,
  total DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  items_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS invoices_created_idx ON invoices (created_at);

CREATE TABLE IF NOT EXISTS admin (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  passcode_hash TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  restaurant_name TEXT NOT NULL DEFAULT 'Saffron & Hearth Bistro',
  tax_percent DOUBLE PRECISION NOT NULL DEFAULT 5,
  currency TEXT NOT NULL DEFAULT '$'
);

-- Dish photos uploaded by the admin are stored here (the web server's disk is
-- temporary on Render, the database is permanent).
CREATE TABLE IF NOT EXISTS uploaded_images (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Remembers one-time setup steps (e.g. default menu already inserted)
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Supabase exposes the public schema through its REST API. Turn on Row Level
-- Security (with no policies) so nobody can read these tables with the public
-- anon key. The Express server connects as the database owner and is not affected.
ALTER TABLE tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE uploaded_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_meta ENABLE ROW LEVEL SECURITY;
