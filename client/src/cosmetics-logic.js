// The menu's wardrobe without the DOM: what the signed-in account has earned and wears (GET/POST /api/cosmetics). Guests and
// static hosts have none. Tests inject the account and the request.
import { cleanCosmetics } from '../../shared/game/cosmetics.js';
import { COSMETIC_TEXT } from '../../shared/game/cosmetics-data.js';

export function createWardrobe(account, { fetchFn = (...a) => globalThis.fetch(...a) } = {}) {
  let data = null, owner = null;                 // data = { totals, equipped } of `owner`
  const listeners = new Set(), changed = () => { for (const f of listeners) f(); };

  async function refresh() {
    const name = account.state().username, token = account.token();
    if (!token) { data = null; owner = null; changed(); return; }
    if (owner !== name) { data = null; owner = name; }
    try {
      const r = await fetchFn('/api/cosmetics', { headers: { Authorization: `Bearer ${token}` } });
      const json = r.ok ? await r.json() : null;
      if (json && account.token() === token) data = { totals: json.totals ?? {}, equipped: json.equipped ?? {} };
    } catch { /* offline: keep what we had */ }
    changed();
  }

  /** Wear `id` in `slot` (null: nothing). Returns the text to show. */
  async function wear(slot, id) {
    const r = await account.post('/api/cosmetics', { [slot]: id });
    if (!r.ok) return r.json?.error ?? COSMETIC_TEXT.failed;
    if (data) data = { ...data, equipped: r.json.equipped ?? {} };
    changed();
    return COSMETIC_TEXT.saved;
  }

  return {
    refresh, wear,
    get data() { return data; },
    /** What to send with a solo join (online the server reads it from the account itself). */
    worn: () => cleanCosmetics(data?.equipped) ?? undefined,
    onChange(f) { listeners.add(f); return () => listeners.delete(f); },
  };
}
