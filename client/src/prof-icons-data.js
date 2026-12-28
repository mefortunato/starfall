// One small icon per profession: the outline of the item its soldiers carry on their back (tools/characters/soldiers/packs.py).
// Drawn on a 24 x 24 grid as filled shapes in currentColor. Fixed, trusted markup; pure data, so tests import it in Node.

const S = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';

export const PROFESSION_ICONS = Object.freeze({
  aegis: '<path d="M3 3h18l-1 6.5H4z"/><path d="M4.8 11h14.4l-1.2 5H6z"/><path d="M6.8 17.5h10.4L16 22H8z"/>',                                  // three shield slabs
  lifewright: `<path ${S} stroke-width="2" d="M7.5 7V4.5a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2V7"/><rect x="3" y="7" width="8" height="15" rx="4"/><rect x="13" y="7" width="8" height="15" rx="4"/>`, // two tanks, one pipe
  herald: `<path ${S} stroke-width="2" d="M12 1.5v14M3 4h18"/><path d="M4.5 5h15v7L12 13.5 4.5 12z"/><path d="M11 15h2l3.5 7h-9z"/>`,            // banner and horn
  ravager: `<path ${S} stroke-width="2.6" d="M3.5 3l4 4.5M20.5 3l-4 4.5"/><path d="M6.4 9.6l3.2-3L21 19.5l-.5 2.5-3.6-1.2z"/><path d="M17.6 9.6l-3.2-3L3 19.5l.5 2.5 3.6-1.2z"/>`, // crossed blades
  deadeye: '<path d="M14 3.5L18.5 1 23 6.5l-3.5 4z"/><path d="M12.8 5.2l5.6 6-9.6 9.6-5.4-5.6z"/><path d="M2.4 16.4l5 5.2L5 23l-4-4z"/>',           // a scope tube
  beastcaller: `<path ${S} stroke-width="4" d="M14.5 14.5c4-3 3-10.5-4-11C4.5 3 1.5 9 4 13.5c1.8 3 6 2.5 6.2-.700"/><path d="M12 17h3l-.8 6zM16 17h3l-.8 6zM20 17h3l-.8 6z"/>`, // a horn and claws
  dronewright: `<path ${S} stroke-width="1.8" d="M12 7V3"/><circle cx="12" cy="2.5" r="1.8"/><path fill-rule="evenodd" d="M7 7h10v14H7zM12 10.3a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 0 0 0-7.4z"/><circle cx="12" cy="14" r="1.7"/><path d="M1 9.5l5-1.5v12l-5-1.5zM23 9.5L18 8v12l5-1.5z"/>`, // an open drone dock
});

/** The icon as an <svg> string, or '' for an unknown profession. */
export const professionIcon = (id) => (Object.hasOwn(PROFESSION_ICONS, id ?? '') ? `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${PROFESSION_ICONS[id]}</svg>` : '');
