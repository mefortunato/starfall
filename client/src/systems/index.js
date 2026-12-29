// Client halves of match systems (see shared/game/systems/index.js for the match side).
// Each module default-exports a factory called once per Game, after the scene, HUD and
// controllers exist:
//
//   export default function mySystem(game) {
//     return {
//       id: 'mySystem',             // same id as the match system: its welcome/snap data
//       onWelcome(data) {},         // welcome.sys[id] (undefined if the match sent none)
//       onSnap(data) {},            // snap.sys[id], every snapshot (undefined if none)
//       messages: { mytype(msg) {} }, // match → client message types this system owns
//       frame(dt) {},               // every rendered frame
//       dispose() {},               // tear down DOM, meshes and listeners
//     };
//   }
//
// Put the system's DOM in its own element (create it under #hud) and its CSS in
// client/src/systems/<id>.css imported from the module, so systems don't edit hud.js,
// index.html or style.css. game.js routes any message type it doesn't handle itself to the
// system that lists it.

import stats from './stats.js';
import inventory from './inventory.js';
import aliens from './aliens.js';
import escalation from './escalation.js';

import perks from './perks.js';
import outposts from './outposts-view.js';
import services from './services.js';
import locker from './locker.js';
import vault from './vault.js';
import professions from './professions.js';
import pets from './pets.js';
import melee from './melee.js';
import camps from './camps.js';
import stamina from './stamina.js';
import recall from './recall.js';
import audio from './audio.js';
import comms from './comms.js';
import focusMarks from './focus-marks.js';
import vision from './vision.js';
import redeploy from './redeploy.js';
import gathering from './gathering.js';
import fields from './fields.js';
import workers from './workers.js';
import construction from './construction.js';
import production from './production.js';
import warband from './warband.js';
import starfall from './starfall.js';
import assault from './assault.js';
import lodestone from './lodestone.js';
import feint from './feint.js';
import wiretap from './wiretap.js';
import laststand from './laststand.js';
import scent from './scent.js';
import advisor from './advisor.js';
import teamWindow from './team-window.js';
import draft from './draft.js';
import feats from './feats.js';
import aim from './aim.js';
import guard from './guard.js';
import work from './work.js';
import duel from './duel.js';
import training from './training.js';
import extras from './extras.js';
import gameMenu from './game-menu.js';
import spectate from './spectate.js';
import tiers from './tiers.js';
import teamView from './team-view.js';
import social from './social.js';
import { SPECTATOR_SYSTEMS } from '../spectate-data.js';

// gameMenu is first: its capture-phase key listener must run before the other systems' ones (systems/game-menu.js).
<<<<<<< HEAD
export const CLIENT_SYSTEMS = [gameMenu, stats, inventory, aliens, escalation, perks, outposts, services, locker, vault, professions, pets, melee, camps, stamina, recall, audio, comms, focusMarks, vision, redeploy, gathering, workers, construction, production, warband, tiers, starfall, assault, lodestone, feint, wiretap, laststand, scent, advisor, fields, teamWindow, draft, feats, aim, guard, work, extras, teamView, duel, training];

/** What runs for a spectator (DESIGN §17.23): the systems that draw the world, named in spectate-data.js. spectate's key listener comes right after the menu's, before the others'. */
const BY_NAME = { gameMenu, spectate, stats, inventory, aliens, escalation, outposts, pets, melee, camps, audio, gathering, workers, warband, tiers, starfall, fields, guard, work, extras, lodestone, feint, laststand, scent };
=======
export const CLIENT_SYSTEMS = [gameMenu, stats, inventory, aliens, escalation, perks, outposts, services, locker, vault, professions, pets, melee, camps, stamina, recall, audio, comms, focusMarks, vision, redeploy, gathering, workers, construction, production, warband, starfall, assault, lodestone, feint, wiretap, laststand, scent, advisor, fields, teamWindow, draft, feats, aim, guard, work, extras, teamView, duel, training, social];

/** What runs for a spectator (DESIGN §17.23): the systems that draw the world, named in spectate-data.js. spectate's key listener comes right after the menu's, before the others'. */
const BY_NAME = { gameMenu, spectate, stats, inventory, aliens, escalation, outposts, pets, melee, camps, audio, gathering, workers, warband, starfall, fields, guard, work, extras, lodestone, feint, laststand, scent, social };
>>>>>>> origin/main
export const spectatorSystems = () => SPECTATOR_SYSTEMS.map((name) => BY_NAME[name]);
