// Tunables of the persistent health bars above characters (client/src/hpbars.js) and of the bigger plate on the two
// targeted characters. Numbers and colours only; the rules are in hpbars-logic.js, the drawing in hpbars.js.
import { TARGET } from './minimap-data.js';

export const HPBARS = {
  storageKey: 'starfall.hpbars',
  defaults: { on: true, range: 55 },
  // The "Health bar distance" choices of the options screen (m): beyond this the bars are gone, they fade over the last fadeFrac.
  ranges: [{ m: 30, label: 'Near (30 m)' }, { m: 55, label: 'Medium (55 m)' }, { m: 90, label: 'Far (90 m)' }],
  fadeFrac: 0.35,
  maxBars: 40,          // plain bars drawn at once (nearest first)
  cullMargin: 0.06,     // NDC margin past the screen edge before a bar counts as off-screen
  headGap: 0.18,        // m above the top of the head
  // The plain bar: thin, a little smaller with distance but always readable.
  bar: { width: 46, height: 4, refDist: 14, minScale: 0.62, maxScale: 1.2 },
  fullHpAlpha: 0.55,    // an unhurt character's bar is dimmer; a hurt one is at full strength
  nameRange: 24,        // m: hostile characters show their name this close (the old name plates did; friends have their 3D label)
  lowHp: 0.35,          // at or below: the low tint
  critHp: 0.15,         // at or below: the critical tint
  // Relation colours: [full, low, critical]. "me" is my own soldier in third person.
  colors: {
    me: ['#6dff9a', '#ffd24a', '#ff4a3a'],
    friend: ['#5bc8ff', '#ffd24a', '#ff4a3a'],
    enemy: ['#ff5a4a', '#ffb24a', '#fff2a8'],
    team0: ['#ffcf5a', '#ffb24a', '#ff4a3a'],   // a spectator sees the two factions in their own colours
    team1: ['#ff6a3d', '#ffb24a', '#ff4a3a'],
    neutral: ['#ffb04a', '#ffd86a', '#ff4a3a'],
  },
  // The targeted plate: larger, framed, named, with numbers. Same colours as the minimap's target marks (minimap-data TARGET).
  plate: {
    width: 118,
    lift: 16,           // px between the head and the bottom of the plate (room for the chevron on top)
    states: {
      aim: { color: TARGET.aim, tag: 'Target' },
      fight: { color: TARGET.fight, tag: 'Fighting' },
    },
    // The badge on a plate's top right: can the weapon in hand reach this target now (hpbars-logic rangeState)?
    range: {
      in: { text: 'In range', color: '#6dff9a', title: 'Your equipped weapon reaches this target' },
      far: { text: 'Out of range', color: '#ffb24a', title: 'Too far for your equipped weapon' },
      los: { text: 'No sight', color: '#ff7a6a', title: 'No line of sight to this target' },
    },
  },
};
