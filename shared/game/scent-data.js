// The brood's scent (DESIGN §17.30): a gland out of a dead Broodmother or a beaten raid points the next Vey raid at the building it is smeared on.
// Logic: systems/scent.js; when raids come and what they do to a stronghold: escalation-data.js.

export const SCENT = {
  fromThreat: 4,         // threat level from which a nest's Broodmother leaves a gland (raids start at 5)
  max: 3,                // glands in the world at once
  life: 200,             // s one lies about before it dries out
  take: { range: 3.2, cast: 1.2 },
  smear: { range: 3.6, cast: 2.5, credits: 80 },   // range: m from the building's edge
  scrub: { range: 3.6, cast: 3, credits: 60 },
  notice: 9,             // m from the edge: an owner's soldier this near smells it at once
  warn: 30,              // s before a raid: everyone hears whom it will hit, and the owners of a smeared building learn which one it is
  boost: 1.5,            // a raid that follows a scent has this many times the creatures
  tell: 0.5,             // s between two position messages of a carried gland (own team only)
};

export const SCENT_TAKE = 'item.gland';
export const SCENT_SMEAR = 'item.smear';
export const SCENT_SCRUB = 'item.scrub';

export const ACTION_LIST = [
  {
    id: SCENT_TAKE, name: 'Take Brood Gland', kind: 'perk', icon: 'gland', target: 'self', gcd: false, cooldown: 0, cast: SCENT.take.cast, castBreak: 'both',
    desc: 'Pick up a brood gland. Raiding Vey ignore whoever carries one, unless you shoot them. Smear it on an enemy building and the next raid goes there.',
  },
  {
    id: SCENT_SMEAR, name: 'Smear Scent', kind: 'perk', icon: 'smear', target: 'self', gcd: false, cooldown: 0, cast: SCENT.smear.cast, castBreak: 'both',
    desc: 'Smear the gland on an enemy building. The next Vey raid is bigger, goes there, and leaves your side alone as long as you do not shoot it. After the Breach it goes for that team\'s stronghold.',
  },
  {
    id: SCENT_SCRUB, name: 'Scrub Scent', kind: 'perk', icon: 'scrub', target: 'self', gcd: false, cooldown: 0, cast: SCENT.scrub.cast, castBreak: 'both',
    desc: 'Scrub the brood\'s scent off your building, so that the raid does not come for it.',
  },
];

export const SCENT_TEXT = {
  born: 'The Vey left a brood gland: smear it on an enemy building and the next raid goes there',
  far: 'Move to a brood gland',
  held: 'You already carry a brood gland',
  none: 'You carry no brood gland',
  nowhere: 'Stand next to an enemy building',
  clean: 'There is no scent to scrub here',
  taken: (who) => `${who} carries a brood gland`,
  smeared: (who, what) => `${who} smeared the brood's scent on an enemy ${what}`,
  found: (what) => `Your ${what} reeks of the brood: scrub it, or the next Vey raid comes for it`,
  scrubbed: (who) => `${who} scrubbed off the brood's scent`,
  lost: 'The scent you laid is gone',
  soonYou: (s) => `Vey raid in ${s} s: it is coming for you`,
  soonFoe: (s) => `Vey raid in ${s} s: it is going for the enemy`,
  soonBoth: (s) => `Vey raid in ${s} s: it is coming for both sides`,
  ride: 'The raid follows your scent. It leaves you alone as long as you do not shoot it: go in with it!',
};

/** How bots and the AI commander use it (bot-errands.js, commander.js). */
export const BOT_SCENT = {
  maxDist: 280,          // m a bot walks for a gland
  minHp: 0.5, quitHp: 0.2, threats: 3,
  guns: 34,              // m: a remembered enemy turret this near a building makes a bot prefer another
  gunPenalty: 160,       // m of extra walk it takes to avoid one
  scrubDist: 170,        // m a bot comes to scrub an own building
  ride: 45,              // s before a raid that follows its scent the AI commander may start an assault to go in with it
};
