import { Redis } from '@upstash/redis';

const ROOM_PREFIX = 'nim:room:';
const MATCH_PREFIX = 'nim:match:';
const QUEUE_KEY = 'nim:queue';
const PRESENCE_KEY = 'nim:presence';
const ROOMS_INDEX_KEY = 'nim:rooms_idx';

let _redis = undefined;

function getRedis() {
  if (_redis !== undefined) return _redis;

  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (url && token) {
    _redis = new Redis({ url, token });
  } else {
    _redis = null;
  }
  return _redis;
}

class MemoryStore {
  constructor() {
    this.rooms = new Map();
    this.matches = new Map();
    this.queue = [];
    this.presence = new Map();
  }

  _pruneExpired() {
    const now = Date.now();
    for (const [code, entry] of this.rooms.entries()) {
      if (entry.expiresAt <= now) this.rooms.delete(code);
    }
    for (const [pid, entry] of this.matches.entries()) {
      if (entry.expiresAt <= now) this.matches.delete(pid);
    }
    for (const [pid, ts] of this.presence.entries()) {
      if (now - ts > 30000) this.presence.delete(pid);
    }
  }

  async getRoom(code) {
    this._pruneExpired();
    const entry = this.rooms.get(code);
    return entry ? structuredClone(entry.data) : null;
  }

  async setRoom(code, room, ttlSeconds = 7200) {
    this._pruneExpired();
    this.rooms.set(code, {
      data: structuredClone(room),
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async deleteRoom(code) {
    this.rooms.delete(code);
  }

  async getQueue() {
    const cutoff = Date.now() - 120000;
    this.queue = this.queue.filter((item) => item.ts >= cutoff);
    return structuredClone(this.queue);
  }

  async setQueue(queue) {
    this.queue = structuredClone(queue);
  }

  async getMatch(playerId) {
    this._pruneExpired();
    const entry = this.matches.get(playerId);
    return entry ? structuredClone(entry.data) : null;
  }

  async setMatch(playerId, matchData, ttlSeconds = 300) {
    this.matches.set(playerId, {
      data: structuredClone(matchData),
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async deleteMatch(playerId) {
    this.matches.delete(playerId);
  }

  async heartbeat(playerId) {
    if (!playerId) return;
    this.presence.set(playerId, Date.now());
    this._pruneExpired();
  }

  async getLobbyCounts() {
    this._pruneExpired();
    return {
      onlineCount: Math.max(1, this.presence.size),
      queueCount: (await this.getQueue()).length,
      activeRooms: this.rooms.size,
      storage: 'memory',
    };
  }
}

class UpstashStore {
  constructor(redis) {
    this.redis = redis;
  }

  async getRoom(code) {
    return (await this.redis.get(`${ROOM_PREFIX}${code}`)) || null;
  }

  async setRoom(code, room, ttlSeconds = 7200) {
    const now = Date.now();
    await Promise.all([
      this.redis.set(`${ROOM_PREFIX}${code}`, room, { ex: ttlSeconds }),
      this.redis.zadd(ROOMS_INDEX_KEY, { score: now + ttlSeconds * 1000, member: code }),
    ]);
  }

  async deleteRoom(code) {
    await Promise.all([
      this.redis.del(`${ROOM_PREFIX}${code}`),
      this.redis.zrem(ROOMS_INDEX_KEY, code),
    ]);
  }

  async getQueue() {
    const list = (await this.redis.get(QUEUE_KEY)) || [];
    const cutoff = Date.now() - 120000;
    return Array.isArray(list) ? list.filter((item) => item.ts >= cutoff) : [];
  }

  async setQueue(queue) {
    await this.redis.set(QUEUE_KEY, queue, { ex: 300 });
  }

  async getMatch(playerId) {
    return (await this.redis.get(`${MATCH_PREFIX}${playerId}`)) || null;
  }

  async setMatch(playerId, matchData, ttlSeconds = 300) {
    await this.redis.set(`${MATCH_PREFIX}${playerId}`, matchData, { ex: ttlSeconds });
  }

  async deleteMatch(playerId) {
    await this.redis.del(`${MATCH_PREFIX}${playerId}`);
  }

  async heartbeat(playerId) {
    if (!playerId) return;
    const now = Date.now();
    await Promise.all([
      this.redis.zadd(PRESENCE_KEY, { score: now, member: playerId }),
      this.redis.zremrangebyscore(PRESENCE_KEY, 0, now - 30000),
    ]);
  }

  async getLobbyCounts() {
    const now = Date.now();
    await Promise.all([
      this.redis.zremrangebyscore(PRESENCE_KEY, 0, now - 30000),
      this.redis.zremrangebyscore(ROOMS_INDEX_KEY, 0, now),
    ]);
    const [onlineCount, activeRooms, queue] = await Promise.all([
      this.redis.zcard(PRESENCE_KEY),
      this.redis.zcard(ROOMS_INDEX_KEY),
      this.getQueue(),
    ]);
    return {
      onlineCount: Math.max(1, onlineCount || 0),
      queueCount: queue.length,
      activeRooms: activeRooms || 0,
      storage: 'upstash-redis',
    };
  }
}

export function createStore() {
  const redis = getRedis();
  if (redis) {
    return new UpstashStore(redis);
  }
  return new MemoryStore();
}
