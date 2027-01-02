// What makes the menu behave like a game and not a page: the title screen, full screen (with the keys a browser would
// otherwise take), keyboard menu navigation, and no text selection or browser right-click menu.

const FS_KEY = 'starfall.fullscreen';
// Keys held back from the browser while full screen: Esc stays the game's (holding it still leaves full screen), and Ctrl+W/N/T do not close or cover a battle.
const LOCKED_KEYS = ['Escape', 'KeyW', 'KeyN', 'KeyT'];
const TYPING = /^(INPUT|TEXTAREA|SELECT)$/;

const pref = () => { try { return localStorage.getItem(FS_KEY) !== '0'; } catch { return true; } };
const remember = (on) => { try { localStorage.setItem(FS_KEY, on ? '1' : '0'); } catch { /* private mode */ } };
const enterFullscreen = () => document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {});

export function mountNative({ menu, fullscreenButton, go }) {
  const toggle = () => {
    if (document.fullscreenElement) { remember(false); document.exitFullscreen(); } else { remember(true); enterFullscreen(); }
  };
  if (!document.documentElement.requestFullscreen) fullscreenButton.hidden = true;
  fullscreenButton.addEventListener('click', toggle);

  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) navigator.keyboard?.lock?.(LOCKED_KEYS)?.catch?.(() => {});
    else navigator.keyboard?.unlock?.();
  });
  document.addEventListener('pointerlockchange', () => document.body.classList.toggle('mouse-locked', Boolean(document.pointerLockElement)));
  // With Esc held back from the browser it no longer frees the mouse by itself: do it when nothing in the game used the key.
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !e.defaultPrevented && document.fullscreenElement && document.pointerLockElement) document.exitPointerLock();
  });
  document.addEventListener('contextmenu', (e) => { if (!TYPING.test(e.target?.tagName || '') && e.target.closest?.('#menu, #hud, #title')) e.preventDefault(); });

  // Up and Down walk the menu's buttons, Esc goes back to the home screen. Only while the menu is up and no dialog is over it.
  window.addEventListener('keydown', (e) => {
    if (menu.hidden || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.getElementById('title')) return;
    if (TYPING.test(e.target?.tagName || '') || [...document.querySelectorAll('#lobby, #predeploy, #welcome, .ob-backdrop, .fb-backdrop')].some((el) => !el.hidden)) return;
    if (e.code === 'KeyF') { toggle(); return; }
    if (e.code === 'Escape') { if (menu.dataset.view !== 'home') go('home'); return; }
    if (e.code !== 'ArrowUp' && e.code !== 'ArrowDown') return;
    const home = menu.dataset.view === 'home';
    const list = [...menu.querySelectorAll(home ? '#menu-nav .ui-tab:not([data-tab=home])' : '.view:not([hidden]) button, .view:not([hidden]) input')]
      .filter((el) => !el.disabled && el.getClientRects().length);
    if (!list.length) return;
    e.preventDefault();
    const i = list.indexOf(document.activeElement);
    list[i < 0 ? 0 : (i + (e.code === 'ArrowDown' ? 1 : list.length - 1)) % list.length].focus();
  });

  return {
    /** The title screen: any key or click opens the menu (and lets the browser start sound and full screen). A test driver
     * goes straight in unless `?title` asks for it. */
    title(then) {
      if (navigator.webdriver && !new URLSearchParams(location.search).has('title')) { then(); return; }
      const el = document.createElement('div');
      el.id = 'title';
      el.innerHTML = '<div><h1>STARFALL</h1><p>The war for K-7</p></div><button type="button">Press any key</button>';
      document.body.append(el);
      el.querySelector('button').focus();
      const open = (e) => {
        if (e.type === 'keydown' && /^(Tab|Shift|Control|Alt|Meta|F\d)/.test(e.key)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        window.removeEventListener('keydown', open, true);
        el.removeEventListener('click', open);
        if (pref()) enterFullscreen();
        el.classList.add('gone');
        el.removeAttribute('id');
        el.className = 'title-screen gone';
        setTimeout(() => el.remove(), 500);
        then();
      };
      el.className = 'title-screen';
      window.addEventListener('keydown', open, true);
      el.addEventListener('click', open);
    },
  };
}
