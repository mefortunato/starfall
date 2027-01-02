// The loading screen between the menu and a battle: key art, what is being started, a tip and how much of the game's
// models has arrived. main.js shows it when a battle is asked for and hides it when the battle (or a refusal) appears.

import { LOADING } from './loading-data.js';

export function mountLoading() {
  const el = document.createElement('div');
  el.id = 'loading';
  el.hidden = true;
  el.setAttribute('role', 'status');
  el.innerHTML = '<header><small></small><h2></h2></header><footer><p><b>Field tip</b><span></span></p><em></em><i><i></i></i></footer>';
  document.body.append(el);
  const [kind, name, tip, pct, bar] = ['small', 'h2', 'p span', 'em', 'i i'].map((q) => el.querySelector(q));
  let share = 0, timer = 0, turn = Math.floor(Math.random() * LOADING.tips.length);
  const draw = () => { bar.style.width = `${Math.round(share * 100)}%`; pct.textContent = share < 1 ? `Loading ${Math.round(share * 100)}%` : 'Deploying…'; };
  draw();
  return {
    progress(v) { share = Math.max(share, Math.min(1, v)); draw(); },
    show(title, sub = '') {
      clearTimeout(timer);
      name.textContent = title; kind.textContent = sub;
      tip.textContent = LOADING.tips[turn++ % LOADING.tips.length];
      el.hidden = false; el.classList.remove('gone');
    },
    hide() {
      if (el.hidden || el.classList.contains('gone')) return;
      el.classList.add('gone');
      timer = setTimeout(() => { el.hidden = true; }, LOADING.fadeMs);
    },
  };
}
