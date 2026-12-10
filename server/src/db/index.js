import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env.js';

const dbDir = path.dirname(env.dbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const rawDb = new DatabaseSync(env.dbPath);

// Enable WAL mode and foreign key constraints
rawDb.exec('PRAGMA journal_mode = WAL;');
rawDb.exec('PRAGMA foreign_keys = ON;');

/**
 * Lightweight compatibility layer over Node's built-in node:sqlite DatabaseSync
 * providing .prepare(), .exec(), .pragma(), and .transaction().
 */
export const db = {
  exec: (sql) => rawDb.exec(sql),
  prepare: (sql) => rawDb.prepare(sql),
  pragma: (directive) => rawDb.exec(`PRAGMA ${directive};`),
  transaction: (fn) => {
    return (...args) => {
      rawDb.exec('BEGIN IMMEDIATE');
      try {
        const result = fn(...args);
        rawDb.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          rawDb.exec('ROLLBACK');
        } catch {
          // ignore rollback error if already rolled back
        }
        throw err;
      }
    };
  },
};

/**
 * Create database tables if they do not exist and run lightweight migrations.
 */
export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number INTEGER NOT NULL UNIQUE CHECK (number BETWEEN 1 AND 10),
      status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'occupied'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      table_id INTEGER NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
      FOREIGN KEY (table_id) REFERENCES tables(id)
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      price REAL NOT NULL CHECK (price >= 0),
      image TEXT NOT NULL DEFAULT '',
      prep_minutes INTEGER NOT NULL DEFAULT 10 CHECK (prep_minutes >= 1),
      available INTEGER NOT NULL DEFAULT 1 CHECK (available IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'preparing', 'ready', 'served')),
      note TEXT NOT NULL DEFAULT '',
      placed_at TEXT NOT NULL,
      received_at TEXT,
      preparing_at TEXT,
      ready_at TEXT,
      served_at TEXT,
      FOREIGN KEY (session_id) REFERENCES sessions(id)
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      menu_item_id INTEGER,
      name_snapshot TEXT NOT NULL,
      price_snapshot REAL NOT NULL,
      prep_minutes_snapshot INTEGER NOT NULL DEFAULT 10,
      quantity INTEGER NOT NULL CHECK (quantity >= 1),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT NOT NULL UNIQUE,
      session_id TEXT NOT NULL UNIQUE,
      table_number INTEGER NOT NULL,
      subtotal REAL NOT NULL,
      tax REAL NOT NULL,
      tax_percent REAL NOT NULL DEFAULT 5,
      total REAL NOT NULL,
      created_at TEXT NOT NULL,
      items_json TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES sessions(id)
    );

    CREATE TABLE IF NOT EXISTS admin (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      passcode_hash TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      restaurant_name TEXT NOT NULL DEFAULT 'Saffron & Hearth Bistro',
      tax_percent REAL NOT NULL DEFAULT 5,
      currency TEXT NOT NULL DEFAULT '$'
    );
  `);

  seedInitialData();
}

/**
 * Seed 10 tables, default settings, and 14 realistic menu items if empty.
 */
function seedInitialData() {
  const tableCount = db.prepare('SELECT COUNT(*) AS count FROM tables').get().count;
  if (tableCount === 0) {
    const insertTable = db.prepare('INSERT INTO tables (number, status) VALUES (?, ?)');
    const tx = db.transaction(() => {
      for (let i = 1; i <= 10; i += 1) {
        insertTable.run(i, 'available');
      }
    });
    tx();
  }

  const settingsCount = db.prepare('SELECT COUNT(*) AS count FROM settings').get().count;
  if (settingsCount === 0) {
    db.prepare(
      'INSERT INTO settings (id, restaurant_name, tax_percent, currency) VALUES (1, ?, ?, ?)'
    ).run('Saffron & Hearth Bistro', 5, '$');
  }

  const menuCount = db.prepare('SELECT COUNT(*) AS count FROM menu_items').get().count;
  if (menuCount === 0) {
    const now = new Date().toISOString();
    const seedDishes = [
      {
        name: 'Truffle Bruschetta',
        description: 'Charred sourdough topped with heirloom tomatoes, basil oil, and black truffle glaze.',
        category: 'Starters',
        price: 9.5,
        image: '/dishes/starters.svg',
        prep_minutes: 8,
      },
      {
        name: 'Crispy Calamari',
        description: 'Lightly dusted calamari rings served with roasted garlic aioli and charred lemon.',
        category: 'Starters',
        price: 12.0,
        image: '/dishes/starters.svg',
        prep_minutes: 10,
      },
      {
        name: 'Roasted Tomato Basil Soup',
        description: 'Velvety vine-ripened tomato bisque finished with cream and herb croutons.',
        category: 'Starters',
        price: 8.0,
        image: '/dishes/starters.svg',
        prep_minutes: 7,
      },
      {
        name: 'Burrata Caprese Salad',
        description: 'Creamy Puglia burrata, sweet balsamic reduction, arugula, and toasted pine nuts.',
        category: 'Starters',
        price: 11.5,
        image: '/dishes/starters.svg',
        prep_minutes: 6,
      },
      {
        name: 'Herb-Crusted Salmon',
        description: 'Pan-seared Atlantic salmon with lemon butter, asparagus, and herbed fingerling potatoes.',
        category: 'Main Course',
        price: 24.0,
        image: '/dishes/main.svg',
        prep_minutes: 18,
      },
      {
        name: 'Wood-Fired Margherita Pizza',
        description: 'San Marzano tomato sauce, fior di latte mozzarella, fresh basil, and extra-virgin olive oil.',
        category: 'Main Course',
        price: 16.5,
        image: '/dishes/main.svg',
        prep_minutes: 14,
      },
      {
        name: 'Wild Mushroom Risotto',
        description: 'Slow-simmered Arborio rice with porcini mushrooms, aged parmesan, and thyme.',
        category: 'Main Course',
        price: 19.0,
        image: '/dishes/main.svg',
        prep_minutes: 16,
      },
      {
        name: 'Grilled Ribeye Steak',
        description: '10oz prime ribeye with rosemary jus, roasted garlic mash, and charred broccolini.',
        category: 'Main Course',
        price: 32.0,
        image: '/dishes/main.svg',
        prep_minutes: 22,
      },
      {
        name: 'Creamy Pesto Tagliatelle',
        description: 'Fresh ribbon pasta tossed in basil-pine nut pesto, sun-dried tomatoes, and pecorino.',
        category: 'Main Course',
        price: 17.5,
        image: '/dishes/main.svg',
        prep_minutes: 13,
      },
      {
        name: 'Fresh Mint Lemonade',
        description: 'House-pressed lemon juice muddled with garden mint and sparkling spring water.',
        category: 'Drinks',
        price: 5.0,
        image: '/dishes/drinks.svg',
        prep_minutes: 3,
      },
      {
        name: 'Iced Caramel Latte',
        description: 'Double-shot espresso poured over cold oat or dairy milk with salted caramel.',
        category: 'Drinks',
        price: 5.5,
        image: '/dishes/drinks.svg',
        prep_minutes: 4,
      },
      {
        name: 'Sparkling Berry Cooler',
        description: 'Crushed blackberries, hibiscus tea, lime zest, and chilled soda.',
        category: 'Drinks',
        price: 6.0,
        image: '/dishes/drinks.svg',
        prep_minutes: 3,
      },
      {
        name: 'Classic Tiramisu',
        description: 'Espresso-soaked savoiardi layered with whipped mascarpone and Dutch cocoa.',
        category: 'Desserts',
        price: 9.0,
        image: '/dishes/desserts.svg',
        prep_minutes: 5,
      },
      {
        name: 'Warm Chocolate Lava Cake',
        description: 'Molten dark chocolate fondant served with Madagascar vanilla bean gelato.',
        category: 'Desserts',
        price: 10.5,
        image: '/dishes/desserts.svg',
        prep_minutes: 12,
      },
    ];

    const insertMenu = db.prepare(`
      INSERT INTO menu_items
        (name, description, category, price, image, prep_minutes, available, created_at, updated_at)
      VALUES
        (@name, @description, @category, @price, @image, @prep_minutes, 1, @now, @now)
    `);

    const tx = db.transaction(() => {
      for (const dish of seedDishes) {
        insertMenu.run({ ...dish, now });
      }
    });
    tx();
  }
}
