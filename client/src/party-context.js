// What a battle's party system (systems/party.js) needs from the menu's side of the page: the party controller (party.js).
// main.js sets it.

let party = null;
export const setParty = (p) => { party = p; };
export const getParty = () => party;
