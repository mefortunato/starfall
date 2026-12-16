-- G.1 (DESIGN §17.18): migrate single-slot armor items (`armor.<family>`) to the chest piece (`armor.<family>.chest`).
-- Implants keep their existing base ids and gain their socket in the item catalog.
UPDATE stash_items
SET item = json_set(item, '$.base', json_extract(item, '$.base') || '.chest')
WHERE json_valid(item)
  AND json_extract(item, '$.base') IN (
    'armor.weave', 'armor.aegis', 'armor.scrapmail', 'armor.rig',
    'armor.graven', 'armor.kestrel', 'armor.lumen', 'armor.sapper'
  );
