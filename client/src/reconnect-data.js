// Auto-reconnect after a lost connection mid-match (client/src/reconnect.js, used by main.js).
export const RECONNECT = {
  delaysMs: [1000, 2500, 5000], // wait before attempt 1, 2, 3 (so 3 attempts); an empty list turns auto-reconnect off
  lostText: 'Connection lost.',
  tryText: (n, total) => `Connection lost. Reconnecting (${n}/${total})…`,
  giveUpSuffix: 'Back at the menu: play online again or solo.',
};
