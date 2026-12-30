// Numbers and texts of the Vault client half (client/src/systems/vault.js, P4.2). The rules and the server's refusal texts live in
// shared/game/vault-data.js; this is only what the page shows.

// Build-menu entries past the tenth have no digit key: a key of their own (the commander's other keys are WASD, arrows, R Q X E, B V G T H F).
export const BUILD_EXTRA_KEYS = { vault: { code: 'Minus', label: '-' }, works: { code: 'Equal', label: '=' } };

export const VAULT_UI = {
  title: 'Team Vault',
  promptBank: 'Use Vault',
  promptBusy: 'Banking…',
  close: 'Close',
  cancel: 'Cancel',
  bank: 'Bank',
  withdraw: 'Withdraw',
  yours: 'Your items',
  team: 'Vault contents',
  noItems: 'Nothing on you to bank.',
  emptyVault: 'The Vault is empty.',
  note: (s) => `Standing still for ${s} s moves one item into the Vault, where it is safe whatever the result. You can only withdraw your own items. Damage or moving cancels.`,
  commanderNote: 'Soldiers bank items here; they are kept safe whatever the result. If the Vault is destroyed its contents spill around it.',
  slotsLine: (used, cap) => `${used}/${cap} slots`,
  slotsDetail: (s) => `${s.base} base${s.module ? ` + ${s.module} module` : ''}${s.perk ? ` + ${s.perk} perk` : ''}`,
  from: (name, mine) => (mine ? 'yours' : `from ${name}`),
  channel: (op, left) => `${op === 'bank' ? 'Banking' : 'Withdrawing'}… ${left} s`,
  equipped: 'equipped',
  button: (n, cap) => `Vault (${n}/${cap})`,
  buttonSelector: '.inv-cmd',
  // Elements that already own the interact key at the same spot: the Vault prompt waits for them.
  // (the Vault then answers to its own key, Alt+V by default, and the prompt moves up a little)
  yieldTo: ['.inv-prompt', '.gth-prompt', '.svc-prompt', '.cn-prompt:not(.fix)', '.rdp-prompt'],
  // (a Repair prompt shares the key: a short press opens the Vault, holding repairs)
  closeExtra: 3,   // m beyond the range the sheet stays open (the server cancels a channel at the range itself)
};
