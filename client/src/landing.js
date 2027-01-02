// The landing page: its pages (Play, Soldier, Gear, How to play, What's new, Settings), the first-visit welcome, and what the
// Play page says about your soldier and the latest release. The pages' own content lives with its features (racepicker.js,
// workshop.js, armory.js, onboarding.js, menu-settings.js); main.js starts the matches.

import './landing.css';
import { makeTabs } from './ui-tabs.js';
import { parseChangelog, hasNews, markNewsSeen, highlights } from './changelog.js';
import { renderGuide } from './onboarding.js';
import { firstVisit, setTraining, trainingState } from './onboarding-data.js';
import changelog from '../../CHANGELOG.md?raw';

const $ = (id) => document.getElementById(id);
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const storage = () => { try { return globalThis.localStorage; } catch { return null; } };

export const VIEWS = [
  { id: 'home', label: 'Home' }, { id: 'play', label: 'Deploy' }, { id: 'soldier', label: 'Soldier' }, { id: 'gear', label: 'Gear' }, { id: 'career', label: 'Career' }, { id: 'friends', label: 'Friends' },
  { id: 'replays', label: 'Replays' },   { id: 'guide', label: 'How to play' }, { id: 'news', label: 'What\'s new' }, { id: 'settings', label: 'Settings' },
  { id: 'reports', label: 'Reports', hidden: true }, // shown to a server's admins (reports-page.js)
];
export const releases = parseChangelog(changelog);

/**
 * pages: { [view id]: { open?(), close?() } } are told when a page comes and goes (also when a match hides the menu).
 * player(): the callsign. onTraining(): starts the training match. Returns { go(id), view, enter(), leave(), sync(), welcome() }.
 */
export function mountLanding({ pages, player, onTraining }) {
  let shown = false;
  const nav = makeTabs({
    cls: 'menu-nav', tabs: VIEWS, active: 'home', stack: false,
    onChange(id) { $('menu').dataset.view = id; if (shown) { pages[last]?.close?.(); last = id; pages[id]?.open?.(); } else last = id; },
  });
  let last = nav.active;
  for (const v of document.querySelectorAll('#menu .view')) nav.pane(v.dataset.view).append(v);
  $('menu-nav').append(nav.bar);
  for (const v of VIEWS) if (v.hidden) nav.show(v.id, false);
  $('menu-views').append(nav.body);
  // The home screen's list has one entry that is no page: the training match.
  const train = h('button', 'ui-tab nav-train');
  train.type = 'button';
  train.append(h('b', null, 'Training'));
  train.onclick = () => onTraining();
  nav.bar.querySelector('[data-tab=play]').after(train);
  $('menu').dataset.view = 'home';
  const dot = h('i', 'nav-dot');
  dot.title = 'New since your last visit';
  nav.bar.querySelector('[data-tab=news]').append(dot);
  document.addEventListener('click', (e) => { const to = e.target.closest?.('#menu [data-go]'); if (to) nav.select(to.dataset.go); });

  // ---- friend requests waiting: a dot on the Friends tab
  const asks = h('i', 'nav-dot');
  asks.hidden = true;
  nav.bar.querySelector('[data-tab=friends]').append(asks);

  // ---- what's new
  const news = document.querySelector('.view[data-view=news]');
  function renderNews() {
    news.replaceChildren(...releases.map((r) => {
      const art = h('article', 'release'), head = h('header');
      head.append(h('h2', null, r.title), h('small', null, [r.version, r.date].filter(Boolean).join(' · ')));
      art.append(head);
      if (r.intro) art.append(h('p', null, r.intro));
      for (const s of r.sections) {
        const ul = h('ul');
        ul.append(...s.items.map((t) => h('li', null, t)));
        art.append(h('h3', null, s.title), ul);
      }
      return art;
    }));
  }
  function renderTeaser() {
    const r = releases[0], box = $('news-teaser');
    if (!r) { box.hidden = true; return; }
    const ul = h('ul'), more = h('button', 'ghost small', 'Everything that changed');
    ul.append(...highlights(r).map((t) => h('li', null, t)));
    more.type = 'button'; more.dataset.go = 'news';
    box.replaceChildren(h('h3', null, 'What\'s new'), h('p', 'side-title', r.title), ul, more);
  }
  pages.news = { open() { renderNews(); markNewsSeen(storage(), releases); dot.hidden = true; } };
  pages.guide = { open() { renderGuide(document.querySelector('.view[data-view=guide]'), player(), onTraining); } };
  dot.hidden = !hasNews(storage(), releases);
  if (dot.hidden) markNewsSeen(storage(), releases);
  renderTeaser();

  // ---- the first visit: one question, before anything else
  const box = $('welcome');
  const api = {
    go: (id) => nav.select(id),
    showTab: (id, on) => nav.show(id, on),
    /** `count` friend requests wait (friends.js). */
    pending(count, text) { asks.hidden = !count; asks.title = text; },
    get view() { return nav.active; },
    /** The menu is on screen (again) / a match took its place. */
    enter() { if (shown) return; shown = true; api.sync(); pages[last]?.open?.(); },
    leave() { if (!shown) return; shown = false; box.hidden = true; pages[last]?.close?.(); },
    /** The training card asks for attention until the training was finished once. */
    sync() { for (const el of [$('play-training'), train]) el.classList.toggle('first', trainingState(storage()) !== 'done'); },
    /** Shows the welcome if this browser has never seen the game. */
    welcome() {
      if (!firstVisit(storage())) return false;
      const sheet = h('div', 'wl-sheet'), name = h('input'), label = h('label', null, 'Your callsign'), start = h('button', 'wl-go', 'Start training'), skip = h('button', 'ghost', 'Go to the main menu');
      sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-labelledby', 'wl-title');
      const title = h('h2', null, 'Welcome to K-7'); title.id = 'wl-title';
      name.maxLength = 16; name.placeholder = 'What others call you'; name.autocomplete = 'off'; name.id = 'wl-name'; label.htmlFor = 'wl-name';
      start.type = skip.type = 'button';
      const done = () => { $('name').value = name.value.trim() || $('name').value; box.hidden = true; };
      start.onclick = () => { done(); onTraining(); };
      skip.onclick = () => { setTraining(storage(), 'later'); done(); $('name').focus(); };
      name.onkeydown = (e) => { if (e.key === 'Enter') start.click(); };
      box.onkeydown = (e) => { if (e.key === 'Escape') skip.click(); };
      const row = h('div', 'wl-row');
      row.append(start, skip);
      sheet.append(title,
        h('p', null, 'Two sides fight over a frontier world. On each, a commander builds the base from above and soldiers fight on the ground. Destroy the enemy stronghold to win.'),
        h('p', null, 'The training match shows you both seats in about five minutes. You cannot lose it, and you can leave at any time.'), label, name, row);
      box.replaceChildren(sheet);
      box.hidden = false;
      name.focus();
      return true;
    },
  };
  return api;
}
