// The game version shown on the menu: package.json's version, injected by Vite (vite.config.js `define`).
export const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
export const RELEASE = 'Release 0';
export const versionLabel = (v = VERSION) => `${RELEASE} · v${v}`;
