-- Run ONCE, after 0001_init.sql. Quantities are stored in "base units":
-- pieces for counted goods, grams/ml/mm for measured goods (qty_scale = 1000).
ALTER TABLE products ADD COLUMN unit TEXT NOT NULL DEFAULT 'piece';
ALTER TABLE products ADD COLUMN qty_scale INTEGER NOT NULL DEFAULT 1;
ALTER TABLE products ADD COLUMN wholesale_price INTEGER;
ALTER TABLE products ADD COLUMN wholesale_min_qty INTEGER;
ALTER TABLE products ADD COLUMN expiry_date TEXT;
ALTER TABLE products ADD COLUMN warranty_months INTEGER;

CREATE TABLE product_packs (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL, size INTEGER NOT NULL CHECK (size > 0), price INTEGER NOT NULL CHECK (price >= 0));

ALTER TABLE order_items ADD COLUMN unit_name TEXT NOT NULL DEFAULT 'piece';
ALTER TABLE order_items ADD COLUMN qty_scale INTEGER NOT NULL DEFAULT 1;

ALTER TABLE orders ADD COLUMN balance_due INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN delivery_address TEXT;
ALTER TABLE orders ADD COLUMN delivery_fee INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN delivery_status TEXT;

CREATE TABLE debt_payments (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), amount INTEGER NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL, reference TEXT, user_id INTEGER NOT NULL, created_at TEXT NOT NULL);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('businessTypes','[]'), ('units','["piece"]'), ('region',''), ('town','');
