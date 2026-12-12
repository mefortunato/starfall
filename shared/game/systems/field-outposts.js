// Outposts on Control Field pads (DESIGN §8.3, roadmap P3.3). The holder of a field builds on its 3 pads (turrets, walls, pylons and one Field
// Relay per field, numbers and texts in ../fields-data.js OUTPOSTS); the rules are ../field-pads.js, which canPlace (rules.js) asks through
// ctx.pads, so the commander's ghost, the server and the AI commander agree. This system
//  - publishes the rules as match.fieldPads (placementContext hands them to canPlace),
//  - spots new pad structures (a relay on a Forward field builds in OUTPOSTS.forwardRelaySeconds),
//  - lets a Field Relay on a pad act as a spawn point and a redeploy target (it is a normal `beacon`), but only for the team that
//    holds the field (reduce hook spawnPoints),
//  - makes the pad structures of the old owner collapse when the field flips; the capturers take turns collecting the structure-kill credits.
// The name `outposts` is taken by the abandoned outposts system (V.2d), hence the id `fieldOutposts`.
//
// API (match.fieldOutposts): rules (the padRules), onPads(team?) → [{ s, field, pad }] structures standing on pads, free(field n) → pads without a
// structure, stats. No messages: a pad structure is a structure (sadd / sdel); the client knows the pads from welcome.sys.fields.

import { MATCH, STRUCTURES } from '../data.js';
import { OUTPOSTS as O } from '../fields-data.js';
import { padRules } from '../field-pads.js';

export default function fieldOutposts(match) {
  const enabled = !!match.fields && match.fields.list().length > 0;
  const rules = padRules({ fields: () => match.fields.list(), structures: () => match.structures.values() });
  match.fieldPads = enabled ? rules : null;
  const seen = new Set();            // structure ids already counted as outposts
  const stats = { built: [0, 0], byType: {}, collapsed: [0, 0], credits: 0, relaySpawns: { bot: 0, person: 0 }, forwardRelays: 0, refused: 0, firstAt: null };
  let acc = 0;

  const onPads = (team) => {
    if (!enabled) return [];
    const fs = match.fields.list(), out = [];
    for (const s of match.structures.values()) {
      if (team !== undefined && s.team !== team) continue;
      const at = rules.on(s, fs);
      if (at) out.push({ s, field: at.field, pad: at.pad });
    }
    return out;
  };

  match.fieldOutposts = {
    rules, onPads, stats,
    free: (n) => {
      const f = match.fields.get(n);
      if (!f) return [];
      const taken = onPads().filter((o) => o.field.n === n).map((o) => o.pad);
      return f.pads.filter((p) => !taken.includes(p));
    },
  };

  return {
    id: 'fieldOutposts',

    tick(dt) {
      if (!enabled) return;
      acc += dt;
      if (acc < 0.25) return;
      acc = 0;
      for (const { s, field } of onPads()) {
        if (seen.has(s.id)) continue;
        seen.add(s.id);
        stats.built[s.team]++;
        stats.byType[s.type] = (stats.byType[s.type] ?? 0) + 1;
        stats.firstAt ??= match.time;
        if (s.type === 'beacon' && field.type === 'forward' && s.progress < 1 && s.buildTime > O.forwardRelaySeconds) {
          s.buildTime = O.forwardRelaySeconds;
          stats.forwardRelays++;
        }
      }
    },

    /** A relay on a field its team no longer holds is no spawn point (the collapse removes it at the flip; this is the safety net). */
    spawnPoints(list, team) {
      if (!enabled) return list;
      const fs = match.fields.list();
      return list.filter((s) => {
        const at = rules.on(s, fs);
        return !at || at.field.owner === team;
      });
    },

    onSpawn(p) {
      if (!enabled || !p.pos) return;
      for (const s of match.structures.values()) {
        if (s.team !== p.team || !STRUCTURES[s.type].spawn || s.type === 'stronghold') continue;
        if (Math.hypot(s.x - p.pos.x, s.z - p.pos.z) > STRUCTURES[s.type].radius + 12) continue;
        if (rules.on(s)) stats.relaySpawns[p.bot ? 'bot' : 'person']++;
        return;
      }
    },

    /** The field changed hands: every structure standing on its pads goes (they belonged to the old owner). */
    onFieldFlip(field, from, to, capturers = []) {
      if (!enabled || from < 0) return;
      const fs = match.fields.list();
      const gone = [...match.structures.values()].filter((s) => { const at = rules.on(s, fs); return at && at.field.n === field.n && s.team !== to; });
      let k = 0;
      for (const s of gone) {
        const by = capturers.length ? capturers[k++ % capturers.length] : null;
        const paid = !!by && s.progress >= 1;
        match.destroyStructure(s, by);
        stats.collapsed[s.team]++;
        if (paid) stats.credits += MATCH.structureKillCredits;
      }
      if (gone.length) match.toTeam(from, { t: 'note', m: O.text.collapsed(field.name) });
    },
  };
}
