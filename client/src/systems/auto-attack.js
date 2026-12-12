// Client half of chain combat (DESIGN §16.8, shared/game/auto-attack.js): the one combat option lives in the player's
// settings (localStorage), is sent to the match as an intent flag (`combat` message: chain) and shown as the Chain HUD
// button and in the key-binding / options screen. The match decides everything; this only keeps and sends the flag.
//
//   game.combatOptions.chain               current value
//   game.combatOptions.set(on), .toggle()  change, save and send
//
// Migration: the old options (persistent auto-attack, auto-target closest; key `starfall.autoAttack`) are gone. Either one
// on means chain on, until the player saves a choice of their own.

export const CHAIN_OPTION = {
  key: 'chain', name: 'Chain combat',
  desc: 'When your fighting target dies or becomes invalid, engage the closest enemy in range and line of sight (soldiers, then aliens, then structures) and stay in combat. Off: combat ends at the kill.',
};

const STORAGE_KEY = 'starfall.combat';
const OLD_KEY = 'starfall.autoAttack';
const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const read = (st, key) => { try { return JSON.parse(st?.getItem(key) ?? 'null'); } catch { return null; } };

/** The saved options: { chain } (an old save with persist or auto on gives chain on). */
export function loadCombatOptions(st = store()) {
  const v = read(st, STORAGE_KEY);
  if (v && typeof v === 'object' && typeof v.chain === 'boolean') return { chain: v.chain };
  const old = read(st, OLD_KEY);
  return { chain: old?.persist === true || old?.auto === true };
}

export function saveCombatOptions(opts, st = store()) {
  try { st?.setItem(STORAGE_KEY, JSON.stringify({ chain: !!opts.chain })); } catch { /* private mode */ }
}

export default function chainCombat(game) {
  const opts = loadCombatOptions();
  const api = {
    get chain() { return opts.chain; },
    set(on) {
      opts.chain = !!on;
      saveCombatOptions(opts);
      game.net.send({ t: 'combat', chain: opts.chain ? 1 : 0 });
      game.hud?.toast?.(`${CHAIN_OPTION.name}: ${opts.chain ? 'on' : 'off'}`, 'info', 1400);
    },
    toggle() { api.set(!opts.chain); },
  };
  game.combatOptions = api;
  return {
    id: 'chainCombat',
    onWelcome() { game.net.send({ t: 'combat', chain: opts.chain ? 1 : 0 }); },
  };
}
