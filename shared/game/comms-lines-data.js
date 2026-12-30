// Bot and AI-commander team chat (N.10b, DESIGN §17.10): call-out templates, rate limits, how bots answer commands and
// when they give their own. Pure data; the logic is bot-comms.js and systems/bot-comms.js. All wording is Starfall's own.
//
// Templates: a few variants per line, one chosen by the comms rng. `{where}` is a team-relative place ("mid left",
// "near our base"), `{what}` a structure name, `{name}` the sender's name.

/** Chat line tags (`chat.kind`): the client filters on them (all / orders only / off). People's own chat has no kind. */
export const LINE_KINDS = ['callout', 'order', 'ack'];

export const LINES = {
  // Call-outs: a bot (or the AI commander) commits to something.
  push:      ['Pushing the {what} {where}', 'Going for the {what} {where}', 'On the {what} {where}, join me'],
  camp:      ['Clearing the camp {where}', 'Taking the Brood camp {where}', 'Pulling the camp {where}'],
  nest:      ['Hunting the nest {where}', 'Clearing the nest {where}', 'Going after the nest {where}'],
  guard:     ['Meeting the raid {where}', 'Raid {where}, defending', 'Holding the raid off {where}'],
  retreat:   ['Retreating, low hp', 'Falling back, I am hurt', 'Pulling out, need to heal'],
  recall:    ['Recalling', 'Beaconing home', 'Recall up, heading home'],
  trip:      ['Heading home to refit', 'Back to base for a refit', 'Going home to restock'],
  need:      ['Need a healer', 'Need help {where}', 'Hurt {where}, need a heal'],
  rally:     ['Rally on me {where}', 'Group up {where}', 'With me {where}, we push together'],
  // The AI commander's orders (kind 'order'), said when it changes the team's order.
  aiDefend:  ['Everyone home, the base is under attack', 'Defend the base, now', 'All back to the stronghold'],
  aiRally:   ['Gather {where}, we push soon', 'Rally {where} and wait for the push', 'Group up {where}'],
  aiAttack:  ['Push the {what} {where}', 'All in on the {what} {where}', 'Hit the {what} {where} now'],
  aiHold:    ['Hold the {what} {where}', 'Guard the {what} {where}', 'Keep the {what} {where} safe'],
  aiCamp:    ['{name}, clear the camp {where}', '{name}, take the Brood camp {where}'],
  aiNest:    ['{name}, clear the nest {where}', '{name}, hunt the nest {where}'],
  // Answers to a command (kind 'ack').
  ack:       ['On it', 'Copy', 'Moving', 'Understood', 'On my way'],
  ackNeed:   ['Coming to you', 'On my way to you', 'Hold on, coming'],
  decline: {
    hurt:     ['Can\'t, low on hp', 'Can\'t, too hurt', 'Need a heal first'],
    fight:    ['Can\'t, in a fight', 'Busy fighting', 'Pinned down here'],
    camp:     ['Can\'t, on a camp', 'Busy with the camp', 'Finishing the camp first'],
    other:    ['Not now', 'Can\'t right now', 'Negative'],
  },
};

/** Team-relative place words. `t` is the share of the way from our base to theirs; `side` is the lateral offset. */
export const PLACES = {
  ownBelow: 0.3, theirAbove: 0.7, // t below / above: our side / their side; between: mid
  flank: 45,                      // metres off the base-to-base line that count as a flank
  near: 30,                       // metres from our or their stronghold that read "near our base" / "at their base"
  words: { own: 'on our side', mid: 'mid', their: 'on their side', ownBase: 'near our base', theirBase: 'at their base', left: 'left', right: 'right' },
};

/** Rate limits for bot and AI-commander lines. Acks bypass the per-bot limit but count towards the team cap. */
export const LINE_RATE = {
  perBot: 20,                              // seconds between two call-outs of one bot
  callouts: { count: 3, window: 10 },      // call-outs per team per window
  team: { count: 6, window: 10 },          // all bot and AI lines (call-outs, orders, acks) per team per window
  aiOrder: 8,                              // seconds between two AI-commander order lines
  acksPerCommand: 2,                       // obeying bots that answer one team command
  declinesPerCommand: 1,                   // declining bots that say why
};

/** How bots answer and give commands (the obedience chance itself is OBEDIENCE in comms-data.js). */
export const BOT_COMMS = {
  think: 1,                       // seconds between looks of the bot-comms system (call-outs, new commands, own calls)
  midFightHurt: 3,                // hurt this recently counts as mid-fight
  hear: { range: 60, joinBonus: 0.1, maxJoin: 2 }, // a bot's rally or need: who hears it, the extra chance, how many join
  needRange: 70,                  // a need call is heard this far (a medic within it is preferred)
  // How long an accepted command steers a bot (seconds, capped by the command's own expiry).
  hold: { attack: 60, defend: 60, rally: 30, retreat: 25, hold: 40, follow: 45, need: 20, focus: 20, clearcamp: 0, clearnest: 0, gather: 150 },
  arrive: 12,                     // metres: at a rally or hold point
  doneAfterArrive: 15,            // seconds a rally ends after arriving (hold stays until its time)
  // Own calls (a bot issues a command at bot priority: heard by nearby teammates, never replaces a team command).
  need: { hp: 0.35, cooldown: 30 },               // in a fight below this hp share, with a medic on the team
  rally: { allies: 1, range: 35, cooldown: 45, push: 45 }, // pushing an enemy structure within `push` m with at most `allies` near
  // A field commander bot uses the team slot only when it is free (never over a person's or the AI commander's command).
  field: { rallyCooldown: 60 },
  callChance: 0.6,                // a call-out moment is spoken with this chance (the rest stay quiet)
};

/** The AI commander: its order changes become team commands, its camp and nest soldiers get clearcamp / clearnest. */
export const AI_ORDERS = {
  mirror: { defend: 'defend', move: 'rally', attack: 'attack' }, // team.order kind → command
  minGap: 6,                       // seconds between two mirrored commands
};

/** A human commander's commands become the team's order (bots read team.order). Command → order kind. */
export const ORDER_MIRROR = { attack: 'attack', defend: 'defend', rally: 'move', hold: 'defend', retreat: 'defend' };

/** Display name and colour of the AI commander's lines. */
export const AI_VOICE = { name: 'AI commander', color: '#9fd8ff' };
