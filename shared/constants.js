// Values shared by client and server. Changing these changes gameplay on both sides.

export const CHUNK_SIZE = 64;       // world units per terrain chunk edge
export const SEA_LEVEL = -4;        // height of the acid sea surface
export const TICK_RATE = 20;        // server snapshots / client state updates per second

export const WALK_SPEED = 7;           // B.3: -12.5% (was 8)
export const SPRINT_SPEED = 14;        // B.3: -12.5% (was 16)
export const MAX_SPEED = 16;        // server-side sanity limit (a bit above sprint)
export const JUMP_VELOCITY = 11;
export const GRAVITY = 30;

export const MAX_NAME_LENGTH = 16;
export const MAX_CHAT_LENGTH = 200;

// Animation states sent over the wire.
export const ANIM = { IDLE: 0, WALK: 1, RUN: 2, AIR: 3 };
