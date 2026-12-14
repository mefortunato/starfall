// Pure helpers for the map on the Redeploy sheet (the same DeployMap as the deploy screen, client/src/deploy-ui.js).
// `all` are the team's spawn points (structures with .data.id), `options` the ones you may jump to from `here`.

/** The destination the sheet has selected: the player's pick while it is still an option, else the first option (or null). */
export function selectedDestination(options, picked) {
  const ids = options.map((s) => s.data.id);
  return ids.includes(picked) ? picked : (ids[0] ?? null);
}

/** What a click on the map does: the id to select, or null when the click landed on the spawn point you stand at (or on nothing). */
export function mapPick(options, id) {
  return options.some((s) => s.data.id === id) ? id : null;
}

/** Whether the Redeploy button may be used: not channelling, not recharging, enough credits, something selected. */
export function canGo({ channeling, cooldown, credits, cost, selected }) {
  return !channeling && cooldown <= 0 && credits >= cost && selected != null;
}
