// Texts and numbers of parties (party.js). Server limits are in server/account-data.js PARTY.

export const PARTY_UI = {
  fastMs: 2500,  // while in a party or invited: how often the page asks (chat arrives this late at most)
  idleMs: 10e3,  // otherwise: how soon an invite shows up
};

export const PARTY_TEXT = {
  title: 'Party',
  none: 'No party. Invite a friend who is online from the list below: you then join battles on the same side and have a chat of your own.',
  invite: 'Invite',
  accept: 'Accept', decline: 'Decline', leave: 'Leave party', remove: 'Remove', cancel: 'Take back', join: 'Join your party', chat: 'Open party chat',
  say: 'Say to your party…', send: 'Send',
  leader: 'leader', online: 'Online', away: 'Away',
  playing: (team, match) => `Playing for ${team} in ${match}`,
  invited: (name) => `${name} invited you to their party`,
  waiting: 'Invited, no answer yet',
  battle: (who, team, match) => `${who} is playing for ${team} in ${match}`,
  together: (names) => `In a party with ${names}`,
  alone: 'Waiting for your invite to be answered',
  badge: (n) => `${n} party invite${n === 1 ? '' : 's'} waiting`,
  // in a battle
  inviteToast: (name) => `${name} invited you to a party. Answer on the main menu.`,
  battleToast: (who, match) => `${who} is in ${match}. Leave this battle and join from the menu to play together.`,
  noParty: 'You are not in a party. Invite friends from the Friends page.',
  tag: '[party] ',
};
