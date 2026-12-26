// Wiretaps (DESIGN §17.28): a soldier taps an enemy relay and their team hears the enemy's orders, a little late. Logic: systems/wiretap.js.

export const WIRETAP = {
  type: 'beacon',           // the structure that can be tapped
  max: 2,                   // taps a team has out at once
  range: 3.4,               // m from the relay's edge to plant or remove one
  plant: { cast: 4, cooldown: 20, credits: 60 },
  pull: { cast: 2, credits: 50 },
  delay: 9,                 // s behind: what it hears is true, but old
  life: 260,                // s before its battery is flat
  notice: { range: 2.6, seconds: 1 },   // an owner's soldier this near the edge for this long finds it
  lie: { hold: 45 },        // s a false order stands in for the real ones
  keep: 8,                  // lines a team keeps
};

export const TAP_PLANT = 'item.wiretap';
export const TAP_PULL = 'item.wirecut';

export const ACTION_LIST = [
  {
    id: TAP_PLANT, name: 'Tap Relay', kind: 'perk', icon: 'wiretap', target: 'self', gcd: false, cooldown: WIRETAP.plant.cooldown, cast: WIRETAP.plant.cast, castBreak: 'move',
    desc: `Tap an enemy relay: your team hears their commander's orders and building plans ${WIRETAP.delay} s late, until they find the tap.`,
  },
  {
    id: TAP_PULL, name: 'Cut Wiretap', kind: 'perk', icon: 'wirecut', target: 'self', gcd: false, cooldown: 0, cast: WIRETAP.pull.cast, castBreak: 'both',
    desc: 'Tear out an enemy wiretap. Or leave it in, and let your commander feed it false orders.',
  },
];

export const TAP_TEXT = {
  plant: 'Tap this relay',
  pull: 'Cut the wiretap',
  far: 'Stand next to an enemy relay',
  already: 'This relay is already tapped',
  notap: 'There is no wiretap here',
  planted: (who) => `${who} tapped an enemy relay: their orders come in ${WIRETAP.delay} s late`,
  found: 'An enemy wiretap on your relay! Cut it, or leave it and feed them false orders',
  cut: (who) => `${who} cut an enemy wiretap`,
  lost: 'One of your wiretaps has gone silent',
  liePick: 'Click where they should think you are going',
  lied: 'The false order is on the wire',
  nolie: 'Nobody is listening in, as far as you know',
};

/** How bots and the AI commander use them (bot-errands.js, systems/wiretap.js). */
export const BOT_TAP = {
  after: 200, every: 40,    // s into the match; s between two tries of a team
  maxDist: 300, minHp: 0.8,
  threats: 3, quitHp: 0.2,  // more enemies near than this, or less health, and it gives up
  guns: 34,                 // m: a remembered enemy turret this near a relay keeps bots off it
  cutDist: 140,             // m: how far a bot comes to cut a tap its team has found
  wait: 45,                 // s bots leave a found tap to a commander who is a person, before they cut it
  feedShare: 0.5,           // share of found taps the AI commander leaves in and lies to
  heed: { seconds: 40, men: 2, near: 60 },   // an overheard attack order within this of an own building sends this many there
};
