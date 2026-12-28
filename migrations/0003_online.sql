-- Run ONCE, after 0002_business.sql.
-- A delivery person is a staff account with is_delivery = 1 (avoids rebuilding the users table).
ALTER TABLE users ADD COLUMN is_delivery INTEGER NOT NULL DEFAULT 0;

-- Website customers. Kept apart from the in-shop customers table on purpose:
-- phone numbers are not verified, so a new account must not see anyone's shop history.
CREATE TABLE shoppers (
  id INTEGER PRIMARY KEY, full_name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL, password_hash TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE shopper_sessions (token_hash TEXT PRIMARY KEY, shopper_id INTEGER NOT NULL REFERENCES shoppers(id), expires_at TEXT NOT NULL);
CREATE TABLE shopper_addresses (
  id INTEGER PRIMARY KEY, shopper_id INTEGER NOT NULL REFERENCES shoppers(id),
  label TEXT NOT NULL, region TEXT NOT NULL, town TEXT NOT NULL, landmark TEXT NOT NULL, gps TEXT NOT NULL DEFAULT '');

CREATE TABLE web_orders (
  id INTEGER PRIMARY KEY, number TEXT UNIQUE, request_id TEXT NOT NULL UNIQUE,
  shopper_id INTEGER NOT NULL REFERENCES shoppers(id), name TEXT NOT NULL, phone TEXT NOT NULL,
  fulfilment TEXT NOT NULL CHECK (fulfilment IN ('delivery','pickup')),
  address TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', pay_choice TEXT NOT NULL,
  items_total INTEGER NOT NULL, delivery_fee INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Processing','On the way','Ready for pickup','Delivered','Cancelled')),
  worker_id INTEGER REFERENCES users(id), delivery_id INTEGER REFERENCES users(id),
  cancel_reason TEXT, confirmed_by TEXT, delivered_at TEXT, created_at TEXT NOT NULL);
CREATE INDEX ix_web_orders_status ON web_orders(status, created_at);

CREATE TABLE web_order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES web_orders(id), product_id INTEGER NOT NULL,
  name TEXT NOT NULL, unit_name TEXT NOT NULL, quantity INTEGER NOT NULL CHECK (quantity > 0), qty_scale INTEGER NOT NULL,
  unit_price INTEGER NOT NULL, line_total INTEGER NOT NULL);

-- One payment per order: always the full amount.
-- Held = cash with the collector. Waiting = Manager must check. Confirmed = Manager has it.
CREATE TABLE web_payments (
  order_id INTEGER PRIMARY KEY REFERENCES web_orders(id), method TEXT NOT NULL CHECK (method IN ('MoMo','Cash')),
  amount INTEGER NOT NULL, reference TEXT NOT NULL DEFAULT '', status TEXT NOT NULL CHECK (status IN ('Held','Waiting','Confirmed')),
  collected_by INTEGER NOT NULL, collected_by_name TEXT NOT NULL, created_at TEXT NOT NULL, confirmed_at TEXT);

CREATE TABLE web_refunds (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES web_orders(id), amount INTEGER NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL, by_name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE web_events (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES web_orders(id), text TEXT NOT NULL, by_name TEXT NOT NULL, created_at TEXT NOT NULL);

INSERT OR IGNORE INTO settings (key, value) VALUES ('momoNumber','');
