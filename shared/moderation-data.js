// Player moderation and friend joining (online only): numbers and texts shared by the server (server/moderation.js) and the
// client panel (client/src/systems/social.js). Mute is the client's own; reports and kicks are the server's.

export const REPORT_REASONS = [
  ['chat', 'Abusive or spam chat'],
  ['name', 'Offensive name'],
  ['cheating', 'Cheating'],
  ['griefing', 'Spoiling the game on purpose'],
  ['other', 'Something else'],
];

export const MODERATION = {
  maxNote: 500,
  chatKept: 20,            // the reported person's last chat lines go with a report
  goneKept: 30,            // people who left that can still be reported or voted out
  reportsPerAddress: 5,    // ...per reportWindow seconds
  reportWindow: 600,
  voteSeconds: 90,         // a kick vote expires after this long
  minVotes: 2,             // and never passes on fewer than this many
  banSeconds: 1800,        // a kicked person cannot come back to that match for this long
  burst: 10, perSec: 2,    // `social` messages per connection
  file: 'reports.jsonl',
};

export const MODERATION_TEXT = {
  kicked: 'You were removed from the match.',
  banned: 'Your account has been banned.',
  reported: 'Report sent. Thank you.',
  reportedAlready: 'You have already reported them in this match.',
  reportRate: 'Too many reports. Try again in a few minutes.',
  reportFailed: 'The report could not be saved.',
  gone: 'That player is no longer in this match.',
  self: 'That is you.',
  host: 'The match host cannot be voted out.',
  spectatorVote: 'Spectators cannot vote.',
  fewVoters: 'A kick vote needs at least 2 other players. Mute them, and report them if it is bad.',
  voted: (who, name, n, need) => `${who} voted to remove ${name} (${n} of ${need}). Open the game menu to vote.`,
  removed: (name) => `${name} was removed from the match.`,
  rate: 'Slow down a little.',
};
