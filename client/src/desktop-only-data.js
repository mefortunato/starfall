// Desktop-first notice (owner decision 2026-12-14): Starfall is played with mouse and keyboard. A touch-only device (no fine
// pointer anywhere) sees a short notice before the menu, with "Try anyway", which is remembered. The touch code that exists
// stays and is reachable; it is just no longer a requirement for new features. Text and the pure decision live here (tested).

export const DESKTOP_ONLY = {
  storageKey: 'starfall.touchOk',
  forceParam: 'desktoponly', // ?desktoponly shows the notice anywhere (smoke test, previews)
  skipParam: 'touch',        // ?touch skips it
  text: {
    kicker: 'Desktop game',
    title: 'Starfall is played on a computer',
    body: 'Commanding a base and fighting on the ground need a mouse and keyboard. Open this page on a desktop or laptop for the full game.',
    copy: 'Copy link',
    copied: 'Link copied',
    tryAnyway: 'Try anyway',
    note: 'Phones and tablets without a keyboard are not supported yet: some screens may not fit or respond.',
  },
};

/** Whether to show the notice. `env`: { coarse, anyFine, webdriver, params (URLSearchParams-like), stored }. */
export function shouldShowDesktopOnly({ coarse, anyFine, webdriver, params, stored }) {
  if (params?.has?.(DESKTOP_ONLY.forceParam)) return true;
  if (params?.has?.(DESKTOP_ONLY.skipParam) || stored) return false;
  if (webdriver) return false; // automated browsers (smoke, HUD audit) test the touch layouts directly
  return !!coarse && !anyFine;
}
