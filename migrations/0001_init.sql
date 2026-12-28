CREATE TABLE users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('Manager','Worker')),
  salt TEXT NOT NULL, password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1, must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, last_login TEXT);
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL);
CREATE TABLE login_attempts (key TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX ix_attempts ON login_attempts(key, at);
CREATE TABLE approvals (token_hash TEXT PRIMARY KEY, manager_id INTEGER NOT NULL, worker_id INTEGER NOT NULL, max_pct REAL NOT NULL, expires_at TEXT NOT NULL);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, sort INTEGER NOT NULL DEFAULT 0, tracks_imei_default INTEGER NOT NULL DEFAULT 0);

-- All money columns are whole pesewas (GH₵1 = 100).
CREATE TABLE products (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, brand TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
  specs TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '', category_id INTEGER REFERENCES categories(id),
  price INTEGER NOT NULL CHECK (price >= 0), original_price INTEGER NOT NULL DEFAULT 0, cost_price INTEGER,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0), low_stock_threshold INTEGER NOT NULL DEFAULT 3,
  ram_gb INTEGER, storage_gb INTEGER, barcode TEXT UNIQUE,
  tracks_imei INTEGER NOT NULL DEFAULT 0, is_popular INTEGER NOT NULL DEFAULT 0, is_archived INTEGER NOT NULL DEFAULT 0,
  image_flag INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE product_images (product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE, mime TEXT NOT NULL, data BLOB NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, email TEXT,
  total_spend INTEGER NOT NULL DEFAULT 0, order_count INTEGER NOT NULL DEFAULT 0, last_purchase TEXT, created_at TEXT NOT NULL);

CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT INTO counters VALUES ('order', 0);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY, order_number TEXT NOT NULL UNIQUE, request_id TEXT NOT NULL UNIQUE,
  worker_id INTEGER NOT NULL REFERENCES users(id), worker_name TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id), customer_name TEXT, customer_phone TEXT,
  subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, tax INTEGER NOT NULL, total INTEGER NOT NULL,
  tendered INTEGER NOT NULL, change_due INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'Completed', exchange_of TEXT, created_at TEXT NOT NULL);
CREATE INDEX ix_orders_created ON orders(created_at);
CREATE INDEX ix_orders_worker ON orders(worker_id, created_at);
CREATE TABLE order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), product_id INTEGER NOT NULL,
  product_name TEXT NOT NULL, specs TEXT, color TEXT, quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL, unit_cost INTEGER, discount_pct REAL NOT NULL DEFAULT 0, line_total INTEGER NOT NULL,
  refunded_qty INTEGER NOT NULL DEFAULT 0 CHECK (refunded_qty <= quantity));
CREATE INDEX ix_items_order ON order_items(order_id);
CREATE TABLE payments (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), method TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0), network TEXT, reference TEXT, payer_phone TEXT);
CREATE INDEX ix_payments_order ON payments(order_id);
CREATE TABLE refunds (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), request_id TEXT NOT NULL UNIQUE,
  by_id INTEGER NOT NULL, by_name TEXT NOT NULL, reason TEXT NOT NULL, amount INTEGER NOT NULL, restock INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE refund_items (id INTEGER PRIMARY KEY, refund_id INTEGER NOT NULL REFERENCES refunds(id), order_item_id INTEGER NOT NULL REFERENCES order_items(id), quantity INTEGER NOT NULL, amount INTEGER NOT NULL);

CREATE TABLE serials (imei TEXT PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id),
  status TEXT NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock','sold','faulty')), order_id INTEGER, added_at TEXT NOT NULL, sold_at TEXT);
CREATE INDEX ix_serials_product ON serials(product_id, status);
CREATE TABLE stock_movements (id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL, type TEXT NOT NULL, delta INTEGER NOT NULL,
  note TEXT, order_id INTEGER, user_id INTEGER NOT NULL, user_name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX ix_moves_product ON stock_movements(product_id, created_at);
CREATE TABLE held_carts (id INTEGER PRIMARY KEY, worker_id INTEGER NOT NULL, label TEXT, data TEXT NOT NULL, held_at TEXT NOT NULL);
CREATE TABLE audit_logs (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, user_name TEXT NOT NULL, action TEXT NOT NULL, description TEXT NOT NULL, amount INTEGER, created_at TEXT NOT NULL);
CREATE INDEX ix_audit_created ON audit_logs(created_at);

-- Neutral defaults only. No users, products, categories or customers.
INSERT INTO settings (key, value) VALUES
 ('shopName',''), ('shopPhone',''), ('shopAddress',''), ('logo',''), ('brandColor','#FF4D00'),
 ('currency','GHS'), ('receiptHeader',''), ('receiptFooter',''), ('orderPrefix','INV-'),
 ('defaultTaxPct','0'), ('promoPct','0'), ('maxDiscountPct.Worker','0'), ('maxDiscountPct.Manager','90'),
 ('defaultLowStock','3'), ('paymentMethods','["Cash","MoMo","Card","Transfer"]'),
 ('momoNetworks','["MTN","Telecel","AirtelTigo"]'), ('priceBands','[]'),
 ('refundReasons','["Faulty","Wrong item","Changed mind"]'),
 ('features','{"imei":true,"barcode":true,"holds":true,"customers":true}'),
 ('workerPermissions','{"refund":false,"addCustomer":true,"holdCart":true}');
