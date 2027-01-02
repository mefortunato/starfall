// Title screen and match bootstrap: the landing page's controls (landing.js holds its pages), then play solo against bots
// (the match runs in this page), take the training match, or join the online battle on the server.

import { mountFeedback, noteSeen } from './feedback.js'; // first: it starts the console-error buffer
import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { createRacePicker } from './racepicker.js';
import { createWardrobe } from './cosmetics-logic.js';
import { mountCosmetics } from './cosmetics-page.js';
import { qPrefs, preloadSoldiers } from './q-character.js';
import { MODEL_WAIT } from './q-character-data.js';
import { joinLook } from './q-race-data.js';
import { createProfessionPicker } from './profession-picker.js';
import { PROFESSIONS } from '../../shared/game/professions-data.js';
import { makeTabs } from './ui-tabs.js';
import { pairingModel, renderPairing } from './pairing-view.js';
import { connectOnline, startSolo, startReplay } from './net.js';
import { openReplay } from './replay-files.js';
import { mountReplays, REPLAY_TEXT } from './replays-page.js';
import { mountReports } from './reports-page.js';
import { YARD, DUEL_LEVELS } from '../../shared/game/duel-data.js';
import { Game } from './game.js';
import { TEAMS, MATCH } from '../../shared/game/data.js';
import { mountArmory } from './armory.js';
import { itemIcon } from './item-icons.js';
import { mountHowTo, mountTips, TIPS_AGAIN_EVENT } from './onboarding.js';
import { resetTips } from './onboarding-data.js';
import { mountLanding } from './landing.js';
import { mountSettings } from './menu-settings.js';
import { TRAINING } from '../../shared/game/training-data.js';
import { getRace } from '../../shared/races.js';
import { versionLabel } from './version.js';
import { loadRememberedLoadout } from './keybinds.js';
import { setYardHost } from './yard-context.js';
import { loadPracticeSetup } from './practice-setup.js';
import { mountHotbarSettings } from './hotbar-settings.js';
import { initQuality, getQuality, rendererOptions, applyToRenderer, applyToGame, onQualityChange, mountQualitySelector, setQuality, rendererBackend } from './quality.js';
import { createReconnect } from './reconnect.js';
import { RECONNECT } from './reconnect-data.js';
import { createAccount, mountAccount } from './account.js';
import { mountLobby, errorText } from './lobby.js';
import { mountProfile } from './profile.js';
import { mountFriends } from './friends.js';
import { createParty, mountPartyCard } from './party.js';
import { setParty } from './party-context.js';
import { PARTY_TEXT } from './party-data.js';
import { mountPredeploy } from './predeploy.js';
import { mountWorkshop } from './workshop.js';
import { hudWindows } from './hud-windows.js';
import { ACCOUNT_TEXT, LOBBY_UI, OPTIONS, DEFAULT_SETTINGS } from './lobby-data.js';
import { startForestKit } from './forest-kit.js';
import './theme.css'; // last: the skin over the components' own sheets
import { startPropKit } from './propkit.js';
import { startArsenal } from './arsenal.js';
import { startCreatureKit } from './creatures.js';
import { startHiveKit } from './hive-kit.js';
import { mountDesktopOnly } from './desktop-only.js';
import { mountNative } from './shell/native.js';
import { mountLoading } from './shell/loading.js';
import { mountMenuAudio } from './shell/menu-audio.js';
import './shell/shell.css'; // after theme.css: the full-screen menu layout
import { mountGamepad } from './gamepad.js';
import { parseInvite } from './social-logic.js';
import { mountInvite } from './invite.js';
import { startVillageKit } from './village-kit.js';

mountDesktopOnly(); // desktop-first (owner decision 2026-12-14): a notice with "Try anyway" on touch-only devices
const loadVillageKit = startVillageKit(); // Q.11: outposts from the Medieval Village MegaKit; the procedural ones stay if it fails or with ?procvillage
const loadPropKit = startPropKit(); // Q.10: crates, barrels, lockers, mines and more from the Essentials Kit; the procedural props stay if it fails or with ?procprops
const loadArsenal = startArsenal();   // the held weapons; plain built-in ones stay if it fails or with ?procgun
const loadCreatureKit = startCreatureKit(); // Q.7: animated creature models (Vey and pets) from Ultimate Monsters and the Essentials Kit; the procedural creatures stay if it fails or with ?proccreatures
const loadHiveKit = startHiveKit(); // V.11: the Vey hive; the procedural mound stays if it fails or with ?proccreatures

const $ = (id) => document.getElementById(id);
const canvas = $('game');
initQuality(); // saved or detected graphics preset, F3 overlay
const loadForestKit = startForestKit({ half: getQuality().forestTexture === 'half' }); // scanned trees and bushes; the built-in shapes stay if it fails
const forceWebGL = new URLSearchParams(location.search).has('webgl');
const renderer = new WebGPURenderer({ canvas, ...rendererOptions(), forceWebGL });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const rendererReady = renderer.init().then(() => {
  applyToRenderer(renderer); // pixel ratio, shadow map
});

// Every model a match needs. It loads on the menu (the race preview's own files first), and a match starts only when it is there, so
// nobody sees plain stand-in models change into the real ones.
let modelsReady = null;
const loading = mountLoading();
const loadModels = () => {
  if (modelsReady) return modelsReady;
  const parts = [preloadSoldiers(), loadVillageKit, loadPropKit, loadArsenal, loadCreatureKit, loadHiveKit, loadForestKit];
  let done = 0;
  for (const p of parts) Promise.resolve(p).finally(() => loading.progress(++done / parts.length)).catch(() => {});
  return (modelsReady = Promise.race([Promise.allSettled(parts), new Promise((r) => setTimeout(r, MODEL_WAIT * 1000))]));
};
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(`starfall.${k}`)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(`starfall.${k}`, JSON.stringify(v)),
};

const prefs = {
  team: store.get('team', 'auto'),
  role: store.get('role', 'soldier'),
  size: store.get('size', MATCH.soldiers),
  skill: store.get('skill', 0.5),
  map: new URLSearchParams(location.search).get('map') ?? store.get('map', 'passes'),
};
$('name').value = localStorage.getItem('starfall.name') || '';
const profPicker = createProfessionPicker($('prof-picker'), store.get('profession', null));
profPicker.onChange((id) => { store.set('profession', id); store.set('practiceProf', id); });
const picker = createRacePicker($('race-picker'), $('race-preview'), localStorage.getItem('starfall.race'));
loadModels();
// The Soldier page: two tabs (ui-tabs.js); each tab's note shows the current pick, and the pairing of the two stays under them.
const menuTabs = makeTabs({
  cls: 'menu-tab-bar',
  tabs: [{ id: 'character', label: 'Character' }, { id: 'profession', label: 'Profession' }],
  active: 'character',
});
for (const sec of [...$('menu-tabs').querySelectorAll('.menu-sec')]) menuTabs.pane(sec.dataset.tab).append(sec);
$('menu-tabs').append(menuTabs.bar, menuTabs.body);
function syncMenuNotes() {
  const race = document.querySelector('#race-picker .race-card.on b')?.textContent || '';
  menuTabs.setNote('character', race);
  const prof = PROFESSIONS[profPicker.profession]?.name;
  menuTabs.setNote('profession', prof);
  $('plate-name').textContent = $('name').value.trim() || 'Recruit';
  $('plate-sub').textContent = `${getRace(picker.race).name} ${prof ?? ''}`;
  $('you-line').textContent = prefs.role === 'soldier' ? `${getRace(picker.race).name} ${prof}` : `Commander, ${getRace(picker.race).name} ${prof} on foot`;
}
// The race x profession pairing panel (DESIGN §17.8): follows both pickers. A commander picks too: it is who they are on foot.
const syncPairing = () => { renderPairing($('pairing'), pairingModel(picker.race, profPicker.profession)); picker.setProfession(profPicker.profession); syncMenuNotes(); };
profPicker.onChange(syncPairing);
picker.onChange(syncPairing);
const syncProf = () => { $('prof-commander').hidden = prefs.role !== 'commander'; syncPairing(); };

// Faction and seat toggles.
function toggles(id, key, options) {
  const box = $(id);
  box.replaceChildren();
  for (const [value, label, sub, color] of options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `opt ${prefs[key] === value ? 'on' : ''}`;
    b.innerHTML = `<b></b><span></span>`;
    b.querySelector('b').textContent = label;
    b.querySelector('span').textContent = sub;
    if (color) b.style.setProperty('--c', color);
    b.onclick = () => { prefs[key] = value; store.set(key, value); toggles(id, key, options); syncProf(); };
    box.append(b);
  }
}
toggles('team-pick', 'team', [
  ['auto', 'Auto', 'Balance the teams'],
  [0, TEAMS[0].name, TEAMS[0].motto, TEAMS[0].color],
  [1, TEAMS[1].name, TEAMS[1].motto, TEAMS[1].color],
]);
toggles('role-pick', 'role', [
  ['soldier', 'Soldier', 'Fight in first or third person'],
  ['commander', 'Commander', 'Build the base, lead the team'],
]);
syncProf();
toggles('map-pick', 'map', OPTIONS.map);
toggles('skill-pick', 'skill', [[0.25, 'Recruit', 'Forgiving bots'], [0.5, 'Veteran', 'Fair fight'], [0.85, 'Elite', 'Sharp shooters']]);
$('size').value = prefs.size;
$('size-label').textContent = `${prefs.size} v ${prefs.size}`;
const armory = mountArmory($('armory'), $('gear-line'), { embedded: true, itemIcon });
$('size').oninput = () => { prefs.size = Number($('size').value); store.set('size', prefs.size); $('size-label').textContent = `${prefs.size} v ${prefs.size}`; syncMenuNotes(); };

$('name').addEventListener('input', () => syncMenuNotes());
const howTo = mountHowTo(() => $('name').value.trim());
window.addEventListener(TIPS_AGAIN_EVENT, () => resetTips(localStorage));
$('version').textContent = versionLabel();
const feedback = mountFeedback({ seed: () => game?.seed });
$('open-feedback').onclick = () => feedback.open();

mountGamepad(() => game); // a controller works on the menus and in every seat

// Ask the server whether online play is on (R0.7). A static host without /healthz just keeps the button as it is.
fetch('/healthz').then((r) => r.json()).then((j) => {
  if (j?.online === false) {
    $('open-lobby').disabled = true; $('open-lobby').dataset.off = '1';
    $('play-online').disabled = true; $('play-online').dataset.off = '1';
    for (const id of ['play-online', 'open-lobby']) $(id).querySelector('span').textContent = 'Online is off on this server. Solo works.';
  }
}).catch(() => {});

let game = null, net = null, previewOn = true, tips = null, refusedText = '', reconnect = null;
let lobbyVia = null; // P5.4: { msg: the lobby create/join message, id: the match we are in } while playing a lobby match

// Accounts, match browser and pre-deploy screen (P5.4). Guests keep working: no token is sent.
const account = createAccount();
const wardrobe = createWardrobe(account); // cosmetics earned by feats: what this account has and wears
const accountUi = mountAccount($('account'), account);
account.onChange(() => { const n = account.state().username; if (n && !$('name').value.trim()) $('name').value = n.slice(0, 16); });
account.init().then(() => wardrobe.refresh());
const lobbyUi = mountLobby($('lobby'), {
  onJoin: (id) => playOnline(false, { msg: { op: 'join', id } }),
  onWatch: (id) => playOnline(false, { msg: { op: 'watch', id } }),
  onCreate: ({ name, settings }) => playOnline(false, { msg: { op: 'create', name, settings } }),
  onBack: () => { if (lobbyVia?.msg.op === 'watch' && !game) { net?.close(); net = null; lobbyReset(''); status(''); } lobbyUi.close(); }, // (also calls off waiting for a broadcast)
});
const predeploy = mountPredeploy($('predeploy'), {
  onDeploy: (bring) => net?.send({ ...onlineJoin(), ...(bring?.length ? { bring } : {}) }), // P5.3: stash uids chosen to bring (the server validates)
  onLeave: () => { net?.send({ t: 'lobby', op: 'leave' }); net?.close(); net = null; lobbyReset(''); lobbyUi.open(); },
});
$('open-lobby').onclick = () => lobbyUi.open();
const native = mountNative({ menu: $('menu'), fullscreenButton: $('toggle-fullscreen'), go: (id) => landing?.go(id) });
const workshopUi = mountWorkshop($('workshop'), account, { embedded: true, onSignIn: () => accountUi.ask() }); // P6.3: needs an account; guests are told to sign in

// The landing page (landing.js). Gear is two tabs: what your account owns, and the free armory of solo battles.
// The armory comes first until somebody is signed in: a guest has no stash to look at.
let gearTab = 'armory';
let gearSeen = false;
const cosmeticsUi = mountCosmetics($('cosmetics'), account, wardrobe, { race: () => picker.race, onSignIn: () => accountUi.ask() });
const gearPages = { stash: workshopUi, armory, cosmetics: cosmeticsUi };
const gearTabs = makeTabs({
  tabs: [{ id: 'stash', label: 'Your stash', note: 'Online, with an account' }, { id: 'armory', label: 'Solo armory', note: 'Free, solo only' }, { id: 'cosmetics', label: 'Cosmetics', note: 'Earned by feats' }],
  active: gearTab, stack: false,
  onChange(id) { gearPages[gearTab].close(); gearTab = id; gearPages[id].open(); },
});
gearTabs.pane('stash').append($('workshop')); gearTabs.pane('armory').append($('armory')); gearTabs.pane('cosmetics').append($('cosmetics'));
$('gear-tabs').append(gearTabs.bar, gearTabs.body);
const replaysUi = mountReplays(document.querySelector('.view[data-view=replays]'), { play: (getBlob, title) => playReplay(getBlob, title) });
const profileUi = mountProfile(document.querySelector('.view[data-view=career]'), account, { onSignIn: () => accountUi.ask() });
const reportsUi = mountReports(document.querySelector('.view[data-view=reports]'), account);
let landing = null; // (made below; the friends page reports waiting requests to it)
const party = createParty(account);
setParty(party);
const joinFriend = ({ id, team }) => { landing.go('play'); playOnline(false, { msg: { op: 'join', id }, team }); };
// The dot on the Friends tab: friend requests and party invites waiting.
const waiting = { friends: [0, ''], party: [0, ''] };
const showWaiting = () => landing?.pending(waiting.friends[0] + waiting.party[0], [waiting.friends, waiting.party].filter(([n]) => n).map(([, text]) => text).join(', '));
const friendsUi = mountFriends(document.querySelector('.view[data-view=friends]'), account, {
  party,
  onSignIn: () => accountUi.ask(),
  onJoin: joinFriend,
  onPending: (count, text) => { waiting.friends = [count, text]; showWaiting(); },
});
mountPartyCard($('party-card'), party, { onJoin: joinFriend });
const settingsRoot = document.querySelector('.view[data-view=settings]');
mountQualitySelector(settingsRoot);
const hotbars = mountHotbarSettings(settingsRoot, {
  player: () => $('name').value.trim(),
  profession: () => profPicker.profession,
  onPractice: (prof) => { store.set('yardMode', 'dummy'); store.set('practiceProf', prof); playDummy(prof); },
});
let keysPage = null;
const settingsPage = { open() { hotbars.open(); keysPage.open(); }, close() { hotbars.close(); keysPage.close(); } };
keysPage = mountSettings(settingsRoot, () => $('name').value.trim());
landing = mountLanding({
  player: () => $('name').value.trim(),
  onTraining: () => playTraining(),
  pages: { gear: { open: () => { if (!gearSeen && account.state().username) gearTabs.select('stash'); gearSeen = true; gearPages[gearTab].open(); }, close: () => gearPages[gearTab].close() }, career: profileUi, friends: friendsUi, replays: replaysUi, settings: settingsPage, reports: reportsUi },
});
const reportsTab = () => landing.showTab('reports', Boolean(account.state().admin));
account.onChange(reportsTab); reportsTab();
party.subscribe((s) => { waiting.party = [s.invites.length, PARTY_TEXT.badge(s.invites.length)]; showWaiting(); });
const goArmory = () => { gearSeen = true; landing.go('gear'); gearTabs.select('armory'); };
$('gear-line').onclick = goArmory;
$('play-training').onclick = () => playTraining();

/** While a match loads nothing else can be pressed; `data-off` buttons stay off. */
const enableButtons = () => { loading.hide(); document.querySelectorAll('#menu button').forEach((b) => { b.disabled = b.dataset.off === '1'; }); };
const disableButtons = () => document.querySelectorAll('#menu button').forEach((b) => { b.disabled = true; });
/** Back to the browser after a lobby attempt ended without a game. */
function lobbyReset(text) {
  const invited = lobbyVia?.team !== undefined; // came by an invite link: the lobby screen is not open, so say it on the menu
  clearInterval(waitTimer); predeploy.hide(); lobbyVia = null; enableButtons(); lobbyUi.setBusy(false); lobbyUi.setStatus(text);
  if (invited) { invite.open(); status(text); }
}

function joinMessage() {
  const name = $('name').value.trim();
  localStorage.setItem('starfall.name', name);
  localStorage.setItem('starfall.race', picker.race);
  // The player's own pick for this profession, if any; otherwise none is sent and the match chooses the smart default.
  const loadout = loadRememberedLoadout(name, profPicker.profession) || undefined;
  return { t: 'join', name, race: picker.race, team: prefs.team === 'auto' ? null : prefs.team, role: prefs.role, profession: profPicker.profession, loadout, look: joinLook(picker.race, qPrefs()) };
}

const onlineJoin = () => ({ ...joinMessage(), ...(lobbyVia?.team != null ? { team: lobbyVia.team } : {}), token: account.token() || undefined }); // the session token rides the join (guests send none); an invite link names the side

/** `acct` and `lobby` answers from the server (P5.4). */
function serverNotice(msg) {
  if (msg.t === 'acct') { if (!msg.ok && account.token()) { account.expire(); accountUi.setNote(ACCOUNT_TEXT.expired); } return; }
  if (msg.k === 'joined') {
    if (lobbyVia) lobbyVia.id = msg.id;
    if (reconnect) net.send(onlineJoin()); // a reconnect into the same match: no pre-deploy screen
    else { loading.hide(); lobbyUi.close(); predeploy.show(msg, { account }); }
  } else if (msg.k === 'wait') showWait(msg.s);
  else if (msg.k === 'hold') game?.spectateCtl?.hold(msg.s);
  else if (msg.k === 'err') {
    const text = errorText(msg);
    if (msg.code === 'bring' && !game && predeploy.isOpen()) { predeploy.refused(text); return; } // P5.3: the gear was refused: stay and change it
    if (game?.spectating) { stop(); showMenu(); status(text); return; } // the broadcast ended for us: they took a seat in another window
    if (game) { game.hud.chat(null, text, 'sys'); return; }
    refusedText = text;
    if (reconnect) { net?.close(); reconnect.failed(text); return; }
    net?.close(); net = null; lobbyReset(text);
  } else if (msg.k === 'left' && msg.why === 'kicked') { // removed by the host or a vote: no reconnect
    if (game) { stop(); showMenu(); } else { net?.close(); net = null; lobbyReset(''); }
    status(msg.m);
  } else if (msg.k === 'left' && lobbyVia?.msg.op === 'watch' && game?.mode !== 'over') { // the match closed under a spectator
    if (game) { stop(); showMenu(); } else { net?.close(); net = null; lobbyReset(''); }
    status(LOBBY_UI.spectatorEnded);
  } else if (msg.k === 'left' && game && msg.why !== 'ended' && msg.why !== 'leave') {
    stop(); showMenu(); status(LOBBY_UI.lost);
  }
}

let waitTimer = null;
/** The broadcast has nothing old enough to show yet: count down in the match browser (Back calls it off). */
function showWait(seconds) {
  const until = performance.now() + seconds * 1000;
  const say = () => { const text = LOBBY_UI.waiting(Math.max(0, Math.ceil((until - performance.now()) / 1000))); lobbyUi.setStatus(text); status(text); };
  loading.hide();
  clearInterval(waitTimer);
  waitTimer = setInterval(say, 500);
  say();
}

function status(text) { $('login-status').textContent = text; }

function startGame(welcome, msgQueue) {
  clearInterval(waitTimer); loading.hide(); lobbyUi.close(); lobbyUi.setBusy(false);
  predeploy.hide();
  if (previewOn) { picker.dispose(); previewOn = false; }
  $('menu').hidden = true;
  landing.leave();
  game = new Game({
    renderer, net, welcome, name: $('name').value.trim(),
    onMenu: () => { stop(); showMenu(); },
    onReplay: () => { stop(); playReplay(lastBattle.blob, lastBattle.title); },
    onAgain: () => {
      if (net.replay) { net.replay.seek(0); net.replay.playing = true; return; }
      const watched = !!game.spectating; stop(); if (watched) playWatch(); else if (inYard) playYard(); else playSolo();   // (after the training match: a real battle)
    },
  });
  applyToGame(game);
  tips?.dispose();
  if (!welcome.spectator && !welcome.sys?.duel && !welcome.sys?.practice && !welcome.sys?.training) tips = mountTips(game);
  for (const m of msgQueue) game.onMessage(m);
}

onQualityChange(() => {
  applyToRenderer(renderer);
  if (game) applyToGame(game);
});

let lastBattle = null;   // the last battle fought or watched in this page, as a replay: { title, blob(), ...digest }
function stop() {
  if (net?.recording?.ready) { const r = net.recording; lastBattle = { title: r.title, blob: r.blob, ...r.digest }; replaysUi.setLast(lastBattle); }
  tips?.dispose(); tips = null;
  if (game) { game.dispose(); game = null; }
  else if (net) net.close();
  net = null;
}

function showMenu() {
  $('menu').hidden = false;
  $('hud').hidden = true;
  enableButtons();
  landing.enter();
  status('');
  location.hash = '';
}

/** Routes messages to the game; a new welcome (next match) rebuilds it. */
function router() {
  return (msg) => {
    if (msg.t === 'note') noteSeen(msg.m);
    if (msg.t === 'acct' || msg.t === 'lobby') { serverNotice(msg); return; }
    if (msg.t === 'refused') { // the server cannot take us (full, off, restarting): say so, stay on the menu
      refusedText = msg.m || 'The server cannot take you right now.';
      if (game) game.hud.chat(null, refusedText, 'sys');
      else { status(refusedText); enableButtons(); }
      return;
    }
    if (msg.t === 'welcome') {
      reconnect?.succeeded(); reconnect = null;
      const view = game?.net.replay ? game.spectateCtl.save() : null; // a jump in a replay: the same view of a new scene
      if (game) {
        // The server started the next match: rebuild the scene around the same connection.
        game.net = { ...net, close() {} };
        game.dispose();
        game = null;
      }
      startGame(msg, []);
      const wanted = lobbyVia?.team, got = msg.players?.find((p) => p.id === msg.you)?.team;
      if (wanted != null && got != null && got !== wanted && !party.state().party) game.hud.toast(`${TEAMS[wanted].name} is full, so you fight for ${TEAMS[got].name}.`, 'info', 7000);
      if (view) game.spectateCtl.restore(view);
      return;
    }
    if (game) game.onMessage(msg);
  };
}

let inYard = false;
const mapName = () => OPTIONS.map.find(([id]) => id === prefs.map)?.[1] ?? 'K-7';

/** The Duel Yard (DESIGN 17.19): one bot, one ring, round after round. */
async function playDuel(level = store.get('duelLevel', YARD.defaultLevel)) {
  reconnect?.cancel(); reconnect = null; lobbyVia = null;
  status('Raking the yard…');
  disableButtons();
  loading.show('Practice yard', 'Duel');
  await rendererReady;
  inYard = true;
  const seed = (store.get('soloSeed', 1000) + 1) >>> 0;
  store.set('soloSeed', seed);
  net = await startSolo({ seed, duel: level, units: store.get('duelUnits', YARD.defaultUnits), extras: store.get('duelExtras', [null, null]), gap: store.get('duelGap', YARD.gap) }, router());
  net.send({ ...joinMessage(), role: 'soldier', loadout: undefined });
}

/** The practice yard's other half (DESIGN 17.19): the same ring with a training dummy, the player's own profession and gear. */
async function playDummy(profession = store.get('practiceProf', profPicker.profession)) {
  reconnect?.cancel(); reconnect = null; lobbyVia = null;
  status('Raking the yard…');
  disableButtons();
  loading.show('Practice yard', 'Training dummy');
  await Promise.all([rendererReady, loadModels()]);
  inYard = true;
  const seed = (store.get('soloSeed', 1000) + 1) >>> 0;
  store.set('soloSeed', seed);
  net = await startSolo({ seed, practice: loadPracticeSetup() }, router());
  net.send({ ...joinMessage(), team: joinMessage().team ?? 0, role: 'soldier', profession, loadout: undefined });
}

/** The practice yard, on the side last used. */
const playYard = () => (store.get('yardMode', 'dummy') === 'duel' ? playDuel() : playDummy());

setYardHost({
  account: () => account,
  /** From inside the yard: switch between the dummy and the duel, or change profession (both start the yard afresh). */
  open({ mode, profession }) {
    if (mode) store.set('yardMode', mode);
    if (profession) store.set('practiceProf', profession);
    stop();
    $('hud').hidden = true;
    playYard();
  },
});

/** The training match (DESIGN 17.22): one player, step by step through both seats. Always a soldier first, on the same map. */
async function playTraining() {
  inYard = false;
  reconnect?.cancel(); reconnect = null; lobbyVia = null;
  status('Preparing the training ground…');
  disableButtons();
  loading.show('Training', 'Both seats, step by step');
  await Promise.all([rendererReady, loadModels()]);
  net = await startSolo({ seed: TRAINING.seed, training: true }, router());
  const join = joinMessage();
  net.send({ ...join, team: join.team ?? 0, role: 'soldier', loadout: undefined });
}

/** Watch a battle of bots in this page (DESIGN 17.23): no seat, no delay, no lock. */
async function playWatch() {
  inYard = false;
  reconnect?.cancel(); reconnect = null; lobbyVia = null;
  status('Preparing the battlefield…');
  disableButtons();
  loading.show(mapName(), `Watching · ${prefs.size} v ${prefs.size}`);
  await Promise.all([rendererReady, loadModels()]);
  const seed = (store.get('soloSeed', 1000) + 1) >>> 0;
  store.set('soloSeed', seed);
  net = await startSolo({ seed, soldiers: prefs.size, skill: prefs.skill, settings: { map: prefs.map }, watch: true }, router());
}

/** Plays a saved battle (DESIGN 17.24). getBlob: () => Promise of the file. */
async function playReplay(getBlob, title = '') {
  inYard = false;
  reconnect?.cancel(); reconnect = null; lobbyVia = null;
  if (game) { stop(); }
  $('menu').hidden = false; $('hud').hidden = true;
  status(REPLAY_TEXT.busy);
  disableButtons();
  loading.show('Replay', title);
  try {
    const [replay] = await Promise.all([getBlob().then(openReplay), rendererReady, loadModels()]);
    net = startReplay(replay, title, router());
    net.replay.seek(0);
  } catch (e) { stop(); showMenu(); status(e.message); }
}

async function playSolo() {
  inYard = false;
  reconnect?.cancel(); reconnect = null; lobbyVia = null;
  const problem = armory.problem();
  if (problem) { goArmory(); status(problem); return; }
  status('Preparing the battlefield…');
  disableButtons();
  loading.show(mapName(), `Solo battle · ${prefs.size} v ${prefs.size}`);
  await Promise.all([rendererReady, loadModels()]);
  const seed = (store.get('soloSeed', 1000) + 1) >>> 0;
  store.set('soloSeed', seed);
  net = await startSolo({ seed, soldiers: prefs.size, skill: prefs.skill, settings: { map: prefs.map, ...armory.settings(), ...(new URLSearchParams(location.search).has('fog') ? { vision: true } : new URLSearchParams(location.search).has('nofog') ? { vision: false } : {}) } }, router()); // ?fog / ?nofog: force the fog of war on or off in solo (U.4: on by default, VISION.sandbox in vision-data.js; ?nofog is for smoke scenarios that need a fully visible map)
  const gear = armory.gear(); // Sandbox Armory loadout: solo only, online sends none
  const mine = { ...joinMessage(), cosmetics: wardrobe.worn() }; // solo has no server to read them from the account
  net.send(gear ? { ...mine, gear } : mine);
}

async function playOnline(retry = false, via = null) {
  if (via) lobbyVia = via; else if (!retry) lobbyVia = null;
  if (!retry) invite.hide();
  if (!retry) {
    if (via) { lobbyUi.setBusy(true); lobbyUi.setStatus('Establishing uplink…'); }
    reconnect?.cancel(); reconnect = null;
    status('Establishing uplink…');
    refusedText = '';
    disableButtons();
    loading.show('Online battle', 'Establishing uplink');
  }
  await Promise.all([rendererReady, loadModels()]);
  let closed = false;
  const mine = net = connectOnline(router(), () => {
    if (net !== mine || closed) return; // a stale or repeated close (the socket reports both error and close)
    closed = true;
    if (game) { // the server went away mid-match (restart, network): back to the menu, then try to get back in
      stop(); showMenu();
      if (refusedText || !RECONNECT.delaysMs.length) status(`${refusedText || RECONNECT.lostText} ${RECONNECT.giveUpSuffix}`);
      else startReconnect();
    } else if (reconnect) reconnect.failed(refusedText); // an attempt that never got a welcome
    else { status(refusedText || 'Could not reach the server. You can play solo.'); enableButtons(); if (lobbyVia) { net = null; lobbyReset(refusedText || 'Could not reach the server.'); } }
  });
  // The same name as before: the server seats us as a fresh player in whatever match it has now. A lobby match is entered
  // with a `lobby` message first; its `joined` answer (serverNotice) leads to the pre-deploy screen and then the join.
  if (lobbyVia) net.send({ t: 'lobby', ...(lobbyVia.msg.op === 'watch' ? { name: $('name').value.trim() } : {}), ...(retry && lobbyVia.id && lobbyVia.msg.op !== 'watch' ? { op: 'join', id: lobbyVia.id } : lobbyVia.msg), token: account.token() || undefined });
  else net.send(onlineJoin());
}

/** Up to RECONNECT.delaysMs.length attempts to rejoin; otherwise the menu message. */
function startReconnect() {
  disableButtons();
  status(RECONNECT.tryText(1, RECONNECT.delaysMs.length));
  reconnect = createReconnect({
    delays: RECONNECT.delaysMs,
    onAttempt: (n, total) => { status(RECONNECT.tryText(n, total)); playOnline(true); },
    onGiveUp: (why) => {
      reconnect = null;
      status(`${why || RECONNECT.lostText} ${RECONNECT.giveUpSuffix}`);
      enableButtons();
    },
  });
  reconnect.begin();
}

// An invite link (`?join=<match>&team=<0|1>`): a card on the Play page instead of jumping straight in, so the friend can name themselves first.
const invite = mountInvite($('invite'), parseInvite(location.search), { onJoin: ({ id, team }) => playOnline(false, { msg: { op: 'join', id }, team }) });

$('play-solo').onclick = () => playSolo();
$('play-watch').onclick = () => playWatch();
$('play-duel').onclick = () => playYard();
$('play-online').onclick = () => playOnline();
$('login-form').onsubmit = (e) => { e.preventDefault(); playSolo(); };

window.addEventListener('resize', () => renderer.setSize(window.innerWidth, window.innerHeight));

// For poking at a running match from the browser console.
window.starfall = {
  /** Movable HUD windows (U.2): starfall.hudWindows.reset(), .setUnlocked(true) ... */
  hudWindows,
  get game() { return game; },
  /** What the renderer drew last frame (calls, triangles, ...), for budget checks: starfall.renderStats(). */
  renderStats() { return game?.budget?.stats() ?? null; },
  /** Active renderer backend ('WebGPU' or 'WebGL2'). */
  rendererBackend() { return rendererBackend(renderer); },
  /** Switch the graphics preset from the console: starfall.setQuality('low'). */
  setQuality(name) { return setQuality(name).name; },
};

// ?solo, ?online, ?watch (bots here) or ?watch=main (a match on the server, by id) jumps straight in (handy for testing).
const q = new URLSearchParams(location.search);
if (q.has('solo')) playSolo();
else if (q.get('watch')) playOnline(false, { msg: { op: 'watch', id: q.get('watch') } });
else if (q.has('watch')) playWatch();
else if (q.has('practice')) playDummy();
else if (q.has('duel')) playDuel(Math.max(1, Math.min(DUEL_LEVELS.length, Math.round(+q.get('duel')) || store.get('duelLevel', YARD.defaultLevel))));
else if (q.has('online')) playOnline();
else if (q.has('training')) playTraining();
else {
  landing.enter();
  mountMenuAudio($('menu'));
  native.title(() => { if (invite.open()) landing.go('play'); else landing.welcome(); });
}
