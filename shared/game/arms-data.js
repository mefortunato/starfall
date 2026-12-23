// Who may carry what besides their unit's own weapon (DESIGN §17.20 C). A match with the profession extras on asks this; `who` is
// { prof, rank } there and null everywhere else (then the old rule holds: everybody may carry everything their base has unlocked).

/** Per weapon: profession → the rank of its extra from which it may be carried. Weapons not named here are for everyone. */
export const ARMS = {
  pistol: { deadeye: 1 },
  carbine: { deadeye: 1 },
  scatter: { deadeye: 1 },
  rail: { deadeye: 2 },
  launcher: {},                                    // the Dronewright's drone carries it (PET_RANKS.drone.rig)
  mender: { lifewright: 0, dronewright: 0 },
};

/** Spare magazines a gun comes with, and the share of a magazine a landed swing puts back. */
export const AMMO = { mags: 3, blow: 0.1, refillEvery: 1, refill: 0.25, near: 16 };   // refill: share of the spare rounds per refillEvery s at the stronghold, a relay or the Vault; near: m

export const mayCarry = (id, who) => !who || !ARMS[id] || (who.rank ?? 0) >= (ARMS[id][who.prof] ?? Infinity);

/** A loadout ({ unit, primary, mender, grenades }) without what `who` may not carry; `guns: false`: not even the Pulse Pistol. */
export function outfit(l, who) {
  if (!who) return l;
  return { ...l, primary: l.primary && mayCarry(l.primary, who) ? l.primary : null, mender: !!l.mender && mayCarry('mender', who), guns: mayCarry('pistol', who), limited: true };
}
