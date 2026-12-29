// Cosmetics earned by feats (DESIGN §11.4): what there is and what earns it. Numbers and texts only; the pure rules are in
// cosmetics.js, the looks (colours, shapes) in client/src/cosmetics-look-data.js. Cosmetics are paint: nothing in the
// simulation reads them.
//
// `need` is one of: { total: n } (n feats completed, any), { family: id, count: n } (n feats of one family completed),
// { feat: id, count: n } (one feat completed n times). A feat completes at most once per match (systems/feats.js).

export const COSMETIC_SLOTS = ['emblem', 'marking', 'finish'];
export const SLOT_NAMES = { emblem: 'Emblem', marking: 'Markings', finish: 'Hardware finish' };
export const SLOT_HINTS = {
  emblem: 'Worn on the left breast and the left shoulder plate',
  marking: 'Painted on the helm, chest, arms and legs',
  finish: 'The metal of the joints, bolts and worn edges',
};

const emblem = (family, name, count = 3) => ({ id: `emblem.${family}`, slot: 'emblem', name, need: { family, count } });

export const COSMETICS = [
  emblem('assault', 'Spearhead'),
  emblem('breach', 'Broken Wall'),
  emblem('precision', 'Sightline'),
  emblem('bulwark', 'Bastion'),
  emblem('support', 'Lifeline'),
  emblem('hunter', 'Fang'),
  emblem('field', 'Standard'),
  emblem('mobility', 'Courier Wing'),
  emblem('command', 'High Star', 2),
  { id: 'marking.stripe', slot: 'marking', name: 'Centre Stripe', need: { total: 3 } },
  { id: 'marking.bands', slot: 'marking', name: 'Service Bands', need: { total: 15 } },
  { id: 'marking.chevrons', slot: 'marking', name: 'Veteran Chevrons', need: { total: 40 } },
  { id: 'marking.claws', slot: 'marking', name: 'Tyrant Claws', need: { feat: 'hunter.tyrant', count: 1 } },
  { id: 'finish.copper', slot: 'finish', name: 'Copper', need: { total: 25 } },
  { id: 'finish.blacksteel', slot: 'finish', name: 'Blued Steel', need: { total: 60 } },
  { id: 'finish.palesteel', slot: 'finish', name: 'Pale Steel', need: { total: 120 } },
];

export const COSMETIC_TEXT = {
  none: 'None',
  signIn: 'Sign in to earn and wear cosmetics. You can try any of them on here.',
  intro: 'Earned by feats in online matches. They change only how your armour is painted, never how you play.',
  locked: 'Locked',
  unlocked: (names) => `Unlocked: ${names.join(', ')}`,
  saved: 'Saved',
  failed: 'Could not save',
  preview: 'Trying on (locked)',
};
