// Values shared by client and server. Changing these changes gameplay on both sides.

export const CHUNK_SIZE = 64;       // world units per terrain chunk edge
export const SEA_LEVEL = -4;        // height of the acid sea surface
export const TICK_RATE = 20;        // server snapshots / client state updates per second

// N.7: two gears. Jogging is free; sprinting (hold the sprint key) costs stamina (shared/game/stamina-data.js).
export const JOG_SPEED = 8.5;          // base gear, costs nothing
export const SPRINT_SPEED = 13;        // stamina-limited gear (was a free 14 before N.7)
export const RUN_ANIM_SPEED = 4.5;     // m/s: above this a soldier plays the run animation (below: walk)
export const MAX_SPEED = 16;        // server-side sanity limit (a bit above sprint)
export const JUMP_VELOCITY = 11;
export const GRAVITY = 30;

export const MAX_NAME_LENGTH = 16;
export const MAX_CHAT_LENGTH = 200;
export const SPECTATOR_COLOR = '#b7c3cc';   // of a spectator's name in the chat: neither team's

// Animation states sent over the wire.
export const ANIM = { IDLE: 0, WALK: 1, RUN: 2, AIR: 3 };
