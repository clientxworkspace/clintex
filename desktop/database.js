const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

let db;
let dbFilePath = '';
let readyPromise = Promise.resolve();

function generateUuid() {
  return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
}

function dbRunRaw(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) {
        console.error('DB Run error:', err, 'SQL:', sql);
        reject(err);
      } else {
        resolve({ id: this.lastID, changes: this.changes });
      }
    });
  });
}

function dbGetRaw(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) {
        console.error('DB Get error:', err, 'SQL:', sql);
        reject(err);
      } else {
        resolve(row);
      }
    });
  });
}

function dbAllRaw(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) {
        console.error('DB All error:', err, 'SQL:', sql);
        reject(err);
      } else {
        resolve(rows);
      }
    });
  });
}

async function ensureSyncSchema() {
  await dbRunRaw(`
    CREATE TABLE IF NOT EXISTS sync_meta (
      key TEXT PRIMARY KEY,
      value TEXT
    )
  `);

  const tables = ['clients', 'domains', 'income', 'invoices', 'leads'];
  const syncColumns = [
    { name: 'uuid', def: 'TEXT' },
    { name: 'created_at', def: 'TEXT' },
    { name: 'updated_at', def: 'TEXT' },
    { name: 'is_deleted', def: 'INTEGER DEFAULT 0' },
    { name: 'sync_status', def: "TEXT DEFAULT 'pending'" }
  ];

  const now = new Date().toISOString();

  for (const table of tables) {
    const columns = await dbAllRaw(`PRAGMA table_info(${table})`);
    const existingNames = new Set((columns || []).map((c) => c.name));

    for (const col of syncColumns) {
      if (!existingNames.has(col.name)) {
        await dbRunRaw(`ALTER TABLE ${table} ADD COLUMN ${col.name} ${col.def}`);
      }
    }

    await dbRunRaw(`CREATE UNIQUE INDEX IF NOT EXISTS idx_${table}_uuid ON ${table}(uuid)`);

    // Backfill existing rows that predate sync columns
    const rowsWithoutUuid = await dbAllRaw(`SELECT id FROM ${table} WHERE uuid IS NULL OR uuid = ''`);
    for (const row of rowsWithoutUuid) {
      await dbRunRaw(
        `UPDATE ${table} SET uuid = ?, created_at = COALESCE(created_at, ?), updated_at = COALESCE(updated_at, ?), is_deleted = COALESCE(is_deleted, 0), sync_status = COALESCE(sync_status, 'pending') WHERE id = ?`,
        [generateUuid(), now, now, row.id]
      );
    }

    await dbRunRaw(
      `UPDATE ${table} SET created_at = COALESCE(created_at, ?), updated_at = COALESCE(updated_at, ?), is_deleted = COALESCE(is_deleted, 0), sync_status = COALESCE(sync_status, 'pending') WHERE created_at IS NULL OR updated_at IS NULL OR is_deleted IS NULL OR sync_status IS NULL`,
      [now, now]
    );
  }

  // Separate unconfirmed leads from confirmed clients
  const clientCols = await dbAllRaw('PRAGMA table_info(clients)');
  const hasIsConfirmed = (clientCols || []).some((c) => c.name === 'is_confirmed');
  if (!hasIsConfirmed) {
    await dbRunRaw('ALTER TABLE clients ADD COLUMN is_confirmed INTEGER DEFAULT 1');
    await dbRunRaw(`
      UPDATE clients SET is_confirmed = 0
      WHERE EXISTS (
        SELECT 1 FROM leads l
        WHERE l.client_id = clients.id
          AND COALESCE(l.is_deleted, 0) = 0
          AND COALESCE(l.status, 'New') NOT IN ('Converted', 'Completed')
      )
      AND NOT EXISTS (
        SELECT 1 FROM leads l2
        WHERE l2.client_id = clients.id
          AND COALESCE(l2.is_deleted, 0) = 0
          AND l2.status IN ('Converted', 'Completed')
      )
      AND NOT EXISTS (SELECT 1 FROM domains d WHERE d.client_id = clients.id AND COALESCE(d.is_deleted, 0) = 0)
      AND NOT EXISTS (SELECT 1 FROM invoices inv WHERE inv.client_id = clients.id AND COALESCE(inv.is_deleted, 0) = 0)
      AND NOT EXISTS (SELECT 1 FROM income inc WHERE inc.client_id = clients.id AND COALESCE(inc.is_deleted, 0) = 0)
    `);
  }
}

function initDatabase(userDataPath) {
  const dbDir = userDataPath;
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  dbFilePath = path.join(dbDir, 'clientx.db');
  db = new sqlite3.Database(dbFilePath);

  readyPromise = new Promise((resolve, reject) => {
    db.run('PRAGMA foreign_keys = ON');

    db.serialize(() => {
      db.all('PRAGMA table_info(clients)', (err, columns) => {
        let needsRecreation = false;
        if (columns && columns.length > 0) {
          if (columns.some((c) => c.name === 'website')) {
            needsRecreation = true;
          }
        }

        const createAllTables = () => {
          db.serialize(() => {
            // 1. Clients Table
            db.run(`
              CREATE TABLE IF NOT EXISTS clients (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                uuid TEXT,
                name TEXT NOT NULL,
                business_name TEXT,
                phone TEXT,
                email TEXT,
                notes TEXT,
                is_confirmed INTEGER DEFAULT 1,
                created_at TEXT,
                updated_at TEXT,
                is_deleted INTEGER DEFAULT 0,
                sync_status TEXT DEFAULT 'pending'
              )
            `);

            // 2. Domains Table
            db.run(`
              CREATE TABLE IF NOT EXISTS domains (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                uuid TEXT,
                client_id INTEGER,
                domain_name TEXT NOT NULL,
                registration_date TEXT,
                expiry_date TEXT,
                renewal_price REAL NOT NULL,
                tax REAL DEFAULT 0,
                total_amount REAL NOT NULL,
                status TEXT NOT NULL,
                created_at TEXT,
                updated_at TEXT,
                is_deleted INTEGER DEFAULT 0,
                sync_status TEXT DEFAULT 'pending',
                FOREIGN KEY(client_id) REFERENCES clients(id) ON DELETE CASCADE
              )
            `);

            // 3. Income Table
            db.run(`
              CREATE TABLE IF NOT EXISTS income (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                uuid TEXT,
                client_id INTEGER,
                amount REAL NOT NULL,
                payment_date TEXT NOT NULL,
                payment_method TEXT NOT NULL,
                description TEXT,
                created_at TEXT,
                updated_at TEXT,
                is_deleted INTEGER DEFAULT 0,
                sync_status TEXT DEFAULT 'pending',
                FOREIGN KEY(client_id) REFERENCES clients(id) ON DELETE SET NULL
              )
            `);

            // 4. Invoices Table
            db.run(`
              CREATE TABLE IF NOT EXISTS invoices (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                uuid TEXT,
                client_id INTEGER,
                invoice_number TEXT UNIQUE NOT NULL,
                issue_date TEXT NOT NULL,
                due_date TEXT,
                subtotal REAL NOT NULL,
                total REAL NOT NULL,
                status TEXT NOT NULL,
                items TEXT,
                created_at TEXT,
                updated_at TEXT,
                is_deleted INTEGER DEFAULT 0,
                sync_status TEXT DEFAULT 'pending',
                FOREIGN KEY(client_id) REFERENCES clients(id) ON DELETE SET NULL
              )
            `);

            // 5. Leads Table
            db.run(`
              CREATE TABLE IF NOT EXISTS leads (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                uuid TEXT,
                client_id INTEGER NOT NULL,
                source TEXT,
                status TEXT,
                priority TEXT,
                next_follow_up TEXT,
                created_at TEXT,
                updated_at TEXT,
                is_deleted INTEGER DEFAULT 0,
                sync_status TEXT DEFAULT 'pending',
                FOREIGN KEY(client_id) REFERENCES clients(id) ON DELETE CASCADE
              )
            `, async () => {
              try {
                await ensureSyncSchema();
                console.log('Database schemas & sync columns verified.');
                resolve();
              } catch (migErr) {
                console.error('Migration error:', migErr);
                reject(migErr);
              }
            });
          });
        };

        if (needsRecreation) {
          console.log('Old schema detected. Dropping tables for recreation...');
          db.run('DROP TABLE IF EXISTS income');
          db.run('DROP TABLE IF EXISTS invoices');
          db.run('DROP TABLE IF EXISTS domains');
          db.run('DROP TABLE IF EXISTS leads');
          db.run('DROP TABLE IF EXISTS clients', createAllTables);
        } else {
          db.all('PRAGMA table_info(leads)', (err2, leadsCols) => {
            const leadsNeedRecreation = leadsCols && leadsCols.some((c) => c.name === 'name');
            if (leadsNeedRecreation) {
              db.run('DROP TABLE IF EXISTS leads', createAllTables);
            } else {
              createAllTables();
            }
          });
        }
      });
    });
  });

  console.log('Database initialized at:', dbFilePath);
}

async function run(sql, params = []) {
  await readyPromise;
  return dbRunRaw(sql, params);
}

async function get(sql, params = []) {
  await readyPromise;
  return dbGetRaw(sql, params);
}

async function all(sql, params = []) {
  await readyPromise;
  return dbAllRaw(sql, params);
}

function getDbPath() {
  return dbFilePath;
}

module.exports = {
  initDatabase,
  run,
  get,
  all,
  getDbPath
};
