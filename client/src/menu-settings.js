// The Settings page of the menu: the same screen as F10 in a battle (keybinds.js), with a stand-in for the running game. It
// reads and writes what the game does, so a change here holds in the next battle.

import { mountKeybindScreen, loadBindings, saveBindings, defaultBindings } from './keybinds.js';
import { loadSprintMode, saveSprintMode, loadSwingAssist, saveSwingAssist } from './controls.js';
import * as bars from './hpbars-logic.js';
import * as team from './team-window-logic.js';
import { loadAttackBarOption, saveAttackBarOption } from './attack-bar-logic.js';

const storage = () => { try { return globalThis.localStorage; } catch { return null; } };

/** What mountKeybindScreen needs of a game, kept in the browser's storage. `player()` is the callsign the keys belong to. */
export function offlineControls(player, store = storage) {
  let owner = '', keys = defaultBindings();
  const ctl = {
    load() { owner = player(); keys = loadBindings(owner, store()); },
    get bindings() { return keys; },
    saveBindings() { saveBindings(owner, keys, store()); },
    resetBindings() { keys = defaultBindings(); ctl.saveBindings(); },
    get sprintMode() { return loadSprintMode(); },
    setSprintMode: saveSprintMode,
    get swingAssist() { return loadSwingAssist(); },
    setSwingAssist: saveSwingAssist,
    g: {
      targeting: { bars: {
        get on() { return bars.loadPrefs(store()).on; },
        get range() { return bars.loadPrefs(store()).range; },
        setOptions(o) { bars.savePrefs(store(), { ...bars.loadPrefs(store()), ...o }); },
      } },
      teamWindow: { get prefs() { return team.loadPrefs(store()); }, setOptions(o) { team.savePrefs(store(), { ...team.loadPrefs(store()), ...o }); } },
      hud: { attackBar: { get enabled() { return loadAttackBarOption(store() ?? undefined); }, setEnabled(on) { saveAttackBarOption(on, store() ?? undefined); } } },
    },
  };
  return ctl;
}

export function mountSettings(root, player) {
  const ctl = offlineControls(player);
  const screen = mountKeybindScreen(ctl, root, { inline: true });
  return { open() { ctl.load(); screen.open(); }, close() { screen.close(); } };
}
