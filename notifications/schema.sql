CREATE TABLE IF NOT EXISTS devices (
 endpoint TEXT PRIMARY KEY, uid TEXT NOT NULL, subscription TEXT NOT NULL, since TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS deliveries (
 endpoint TEXT NOT NULL REFERENCES devices(endpoint) ON DELETE CASCADE,
 event TEXT NOT NULL, payload TEXT NOT NULL, lease INTEGER DEFAULT 0,
 done INTEGER DEFAULT 0, PRIMARY KEY(endpoint,event)
);
CREATE TABLE IF NOT EXISTS state (name TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS legacy_order_history (day TEXT PRIMARY KEY, amounts TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS phone_tests (
  id TEXT PRIMARY KEY, uid TEXT NOT NULL, started INTEGER NOT NULL, provider TEXT,
  key_check TEXT NOT NULL, selection TEXT NOT NULL, upstream INTEGER, receipt_hash TEXT NOT NULL,
  received INTEGER, display TEXT, listed TEXT, seen INTEGER
);

CREATE TABLE IF NOT EXISTS order_receipts (
  id TEXT PRIMARY KEY, event TEXT NOT NULL, uid TEXT NOT NULL, provider TEXT NOT NULL,
  started INTEGER NOT NULL, token_hash TEXT NOT NULL, upstream INTEGER,
  received INTEGER, display TEXT, listed TEXT, seen INTEGER, duplicate INTEGER
);
CREATE INDEX IF NOT EXISTS phone_tests_started ON phone_tests(started);
CREATE INDEX IF NOT EXISTS order_receipts_started ON order_receipts(started);

CREATE TABLE IF NOT EXISTS verified_counts (revision INTEGER PRIMARY KEY, saved INTEGER NOT NULL, payload TEXT NOT NULL);
