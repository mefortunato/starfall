// "Report a bug or idea" (R0.8), the parts without a DOM: the text, the diagnostics ring buffers and the request body.
// The form is in feedback.js; the server side (validation, storage) is server/feedback.js.

export const FEEDBACK_EVENT = 'starfall:feedback'; // the key-binding screen sends this to open the form

export const FEEDBACK_TEXT = {
  link: 'Report a bug or idea',
  title: 'Report a bug or idea',
  intro: 'Tell us what went wrong or what you would like. Short is fine.',
  categories: [['bug', 'Bug'], ['idea', 'Idea'], ['other', 'Something else']],
  textLabel: 'What happened, or what is your idea?',
  contactLabel: 'Contact (optional)',
  contactHint: 'An email or handle, only if you want a reply. Leave it empty to stay anonymous.',
  attachLabel: 'Attach diagnostics',
  attachHint: 'Game version, browser, graphics preset, map seed, the last 20 console errors and the last 5 server notes. No chat, no names.',
  send: 'Send',
  cancel: 'Cancel',
  sending: 'Sending…',
  thanks: 'Thank you. Your report was sent.',
  tooShort: 'Write a few words first.',
  offline: 'Could not send the report. Check your connection, or try again later.',
  noServer: 'Reports need the game server. You can still note it on the project issue tracker.',
};

/** Appends to a fixed-size ring (oldest dropped). Strings only, each cut to 300 characters. */
export function pushRing(ring, value, max) {
  ring.push(String(value).slice(0, 300));
  while (ring.length > max) ring.shift();
  return ring;
}

/** The diagnostics block: at most the last 20 errors and last 5 notes, plus what the caller knows. */
export function collectDiagnostics(env) {
  return {
    version: env.version,
    ua: env.ua,
    quality: env.quality,
    seed: Number.isFinite(env.seed) ? env.seed : undefined,
    errors: (env.errors || []).slice(-20),
    notes: (env.notes || []).slice(-5),
  };
}

/** The POST /feedback body. Diagnostics only when `attach`; contact only when typed. */
export function feedbackPayload({ category, text, contact, attach }, env) {
  const body = { category, text: String(text || '').trim() };
  const c = String(contact || '').trim();
  if (c) body.contact = c;
  if (attach) body.diag = collectDiagnostics(env);
  return body;
}
