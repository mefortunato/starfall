// The practice yard's training dummy (DESIGN §17.19): the Duel Yard's ring with a partner that never fights back, so a soldier
// can try their profession, hotbar and gear. Logic: systems/practice.js. Times in seconds, distances in metres.

export const PRACTICE = {
  dummy: { hp: 600, mend: 4, name: 'Training dummy', respawn: 1.5 },   // mend: s without a hit before it is whole again and back on its mark
  gap: 8,                   // m between the player's mark and the dummy's
  rank: 3,                  // rank of the profession's extra when the player has not chosen: every move
  window: 10,               // s of damage the meter adds up
};
