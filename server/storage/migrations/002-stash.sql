-- Stash and catalysts (P5.1, DESIGN §11). An item is a JSON document { base, tier, traits } in `item`;
-- the uid column is globally unique, so an item can belong to only one owner and be stored once.
CREATE TABLE stash_items (
  uid TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  item TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX stash_items_owner ON stash_items(owner);

-- Defence in depth for the 60-item cap (STASH_CAP in server/account-data.js); the stash code checks it first.
CREATE TRIGGER stash_items_cap BEFORE INSERT ON stash_items
WHEN (SELECT COUNT(*) FROM stash_items WHERE owner = NEW.owner) >= 60
BEGIN
  SELECT RAISE(ABORT, 'stash full');
END;

CREATE TABLE catalysts (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  family TEXT NOT NULL,
  count INTEGER NOT NULL CHECK (count >= 0 AND count <= 99),
  PRIMARY KEY (owner, family)
);
