// Client half of the auto-attack modes (DESIGN §17.3, shared/game/auto-attack.js): the two options live in the player's
// settings (localStorage), are sent to the match as flags (`attack` message: persist, auto) and shown on the action bar
// and in the key-binding / options screen. The match decides everything; this only keeps and sends the flags.
//
//   game.autoAttack.persist / .auto      current option values
//   game.autoAttack.set(key, on), .toggle(key)   change, save and send

export const AUTO_OPTIONS = [
  { key: 'persist', action: 'basic.persist', name: 'Persistent auto-attack', desc: 'Auto-attack stays on when you Tab to a new target or the target dies, and resumes on the next target. Q turns it off.' },
  { key: 'auto', action: 'basic.autotarget', name: 'Auto-target closest', desc: 'With no target, and on Tab, the nearest hostile in range and line of sight is selected: soldiers, then aliens, then structures.' },
];

const STORAGE_KEY = 'starfall.autoAttack';
const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export function loadAutoOptions(st = store()) {
  let v = null;
  try { v = JSON.parse(st?.getItem(STORAGE_KEY) ?? 'null'); } catch { /* corrupt: use defaults */ }
  return { persist: v?.persist === true, auto: v?.auto === true };
}

export default function autoAttack(game) {
  const opts = loadAutoOptions();
  const api = {
    get persist() { return opts.persist; },
    get auto() { return opts.auto; },
    set(key, on) {
      if (!(key in opts)) return;
      opts[key] = !!on;
      try { store()?.setItem(STORAGE_KEY, JSON.stringify(opts)); } catch { /* private mode */ }
      game.net.send({ t: 'attack', [key]: opts[key] });
      game.hud?.toast?.(`${AUTO_OPTIONS.find((o) => o.key === key).name}: ${opts[key] ? 'on' : 'off'}`, 'info', 1400);
    },
    toggle(key) { api.set(key, !opts[key]); },
  };
  game.autoAttack = api;
  return {
    id: 'autoAttack',
    onWelcome() { game.net.send({ t: 'attack', persist: opts.persist, auto: opts.auto }); },
  };
}
