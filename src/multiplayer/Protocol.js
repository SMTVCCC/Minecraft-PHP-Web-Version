// Protocol constants and helpers for VoxelCraft WS protocol.
export const MSG = {
  HELLO: 'hello',
  WELCOME: 'welcome',
  JOIN: 'join',
  LEAVE: 'leave',
  TICK: 'tick',
  TICK_BATCH: 'tick.batch',
  BLOCK_SET: 'block.set',
  BLOCK_BREAK: 'block.break',
  ENTITY_SPAWN: 'entity.spawn',
  ENTITY_REMOVE: 'entity.remove',
  CHAT: 'chat',
  MOD_REQUEST: 'mod.request',
  MOD_REJECT: 'mod.reject',
  PING: 'ping',
  PONG: 'pong',
  ERROR: 'error',
};

export const RATE_LIMIT = { chat: 4, chatMsWindow: 1000 };

export function encode(obj) { return JSON.stringify(obj); }
export function decode(raw) {
  try { return JSON.parse(raw); } catch { return null; }
}
