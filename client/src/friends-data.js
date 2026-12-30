// Texts and numbers of the Friends page (friends.js). Server limits are in server/account-data.js FRIENDS.

export const FRIENDS_UI = {
  pollMs: 30e3, // while signed in: keeps you "online" for your friends and the tab's dot current
  openMs: 10e3, // while the page is on screen
};

export const FRIENDS_TEXT = {
  off: 'This server has no accounts, so it has no friends lists.',
  guest: 'Sign in to keep a friends list.',
  signIn: 'Sign in',
  loading: 'Loading…',
  name: 'Their account name',
  add: 'Send request',
  incoming: 'Friend requests',
  friends: 'Friends',
  outgoing: 'Waiting for an answer',
  empty: 'No friends yet. Add one by account name, or with "Add friend" in a match\'s Players and invite panel.',
  accept: 'Accept', decline: 'Decline', cancel: 'Cancel', remove: 'Remove', sure: 'Really remove?', join: 'Join',
  online: 'Online', offline: 'Offline',
  playing: (team, match) => `Playing for ${team} in ${match}`,
  waiting: (n) => `${n} friend request${n === 1 ? '' : 's'} waiting`,
};
