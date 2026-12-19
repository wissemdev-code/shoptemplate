import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const catalogUrl = new URL('../shared/products.json', import.meta.url)
export const products = JSON.parse(readFileSync(catalogUrl, 'utf8'))

const databasePath = resolve(process.cwd(), process.env.DATABASE_PATH ?? './data/store.sqlite')
mkdirSync(dirname(databasePath), { recursive: true })

export const db = new DatabaseSync(databasePath)
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS inventory (
    product_id TEXT NOT NULL,
    variant_id TEXT NOT NULL,
    quantity INTEGER CHECK (quantity IS NULL OR quantity >= 0),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (product_id, variant_id)
  );
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    stripe_session_id TEXT UNIQUE,
    email TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    currency TEXT NOT NULL,
    subtotal_cents INTEGER NOT NULL,
    discount_cents INTEGER NOT NULL,
    shipping_cents INTEGER NOT NULL,
    total_cents INTEGER NOT NULL,
    shipping_name TEXT,
    shipping_line1 TEXT,
    shipping_line2 TEXT,
    shipping_city TEXT,
    shipping_postal_code TEXT,
    shipping_country TEXT,
    status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'expired', 'failed')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS order_items (
    order_id TEXT NOT NULL REFERENCES orders(id),
    product_id TEXT NOT NULL,
    variant_id TEXT NOT NULL,
    product_name TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    unit_price_cents INTEGER NOT NULL,
    PRIMARY KEY (order_id, product_id, variant_id)
  );
`)

const orderColumns = new Set(db.prepare('PRAGMA table_info(orders)').all().map((column) => column.name))
for (const column of [
  'shipping_name',
  'shipping_line1',
  'shipping_line2',
  'shipping_city',
  'shipping_postal_code',
  'shipping_country',
]) {
  if (!orderColumns.has(column)) {
    db.exec(`ALTER TABLE orders ADD COLUMN ${column} TEXT`)
  }
}

const seedInventory = db.prepare(`
  INSERT OR IGNORE INTO inventory (product_id, variant_id, quantity)
  VALUES (?, ?, NULL)
`)

for (const product of products) {
  for (const variant of product.variants) {
    seedInventory.run(product.id, variant.id)
  }
}
