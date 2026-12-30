// Tunable numbers and texts of the end-of-match draft (DESIGN §9, work package P5.3; rules in systems/draft.js).
// Numbers and texts only: a balance pass edits this file, not the logic.

export const DRAFT = {
  // Gear brought into a match (DESIGN §4, §5): at most this many stash items per player (13 soldier slots + 4 module
  // slots), each kind of gear (soldier items, commander modules) checked against the match's gear budget on its own.
  bring: { maxItems: 17 },
  // Seconds between the end of the match and the first turn (the victory screen), and per human turn. A winner who does not
  // pick in time, or who left, gets the best item of the pool (autoPick).
  startDelay: 6,
  pickSeconds: 20,
  // Bots and the AI commander draft too, in contribution order together with the people (owner decision 2026-12-11: a player
  // who is out-contributed by a bot loses that pick, so outplaying the bots matters). true would put every bot after every
  // person instead. Bots take botPickSeconds per pick; their picks belong to nobody and are never stored.
  botsLast: false,
  botPickSeconds: 0.8,
  // Most items in the pool; a larger pool keeps its best items (the rest are destroyed).
  poolMax: 48,
  // Contribution score (DESIGN §9): the draft order. A commander scores the median of the own team's soldiers, so the commander
  // lands in the middle of the order. Ties are broken by a seeded hash of the player id (tieSalt), never Math.random.
  // Points per: damage dealt (hp), kill, assist, item banked, building completed (commander), Control Field captured (each
  // soldier in the zone), field defended (held to the window's end after standing in it against an attacker), alien killed
  // (per point of its alien XP value: a skitter 8, a Broodmother 80, the Tyrant 300), hp healed on team mates, hp repaired,
  // dominance (per point a field makes while the team holds it, to each soldier who captured or defended it: 1 point per 10 s)
  // and perk card picked (commander; the auto-pick after a timeout does not count).
  score: { damage: 0.1, kill: 50, assist: 20, banked: 30, built: 8, capture: 60, defend: 30, alienXp: 2, heal: 0.1, repair: 0.05, dominance: 2, perkPick: 25 },
  tieSalt: 0x5d4af7,
  // Value of an item for the AI pick and the timeout pick: gear rating first, then tier, then the lowest pool id.
  value: { rating: 100, tier: 10 },
};

export const DRAFT_TEXT = {
  bringFresh: 'This match starts everyone without gear: you cannot bring any.',
  bringTooMany: (n) => `You can bring at most ${n} items.`,
  bringOver: (kind, budget) => `The ${kind} you picked are over the match's gear budget of ${budget}.`,
  bringBad: 'Some of that gear is not in your stash.',
  bringUsed: 'Some of that gear is already in another match.',
  bringRepeat: 'The same item was picked twice.',
  bringGuest: 'Sign in to bring gear from your stash.',
  bringInvalid: 'That gear list makes no sense.',
  notYourTurn: 'It is not your turn to pick.',
  noItem: 'That item is not in the pool any more.',
  noDraft: 'There is no draft right now.',
  saved: 'Saved to your stash.',
  guest: 'Sign in before a match to keep what you win.',
  failed: 'Your stash could not be updated. Nothing was lost; the result is kept in the server log.',
};
