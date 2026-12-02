const MAX_MEMORY_ENTRIES = 5000;

export function createRateLimiter({
  windowMs = 60_000,
  max = 60,
  prefix = "rl",
  redisClient = null,
  keyGenerator = (req) => req.ip || req.socket?.remoteAddress || "unknown",
} = {}) {
  const store = new Map();

  function pruneExpired(now) {
    if (store.size < MAX_MEMORY_ENTRIES) return;
    for (const [k, entry] of store.entries()) {
      if (entry.resetAt <= now) store.delete(k);
    }
    if (store.size >= MAX_MEMORY_ENTRIES) {
      store.clear();
    }
  }

  async function incrementMemory(key) {
    const now = Date.now();
    pruneExpired(now);
    const existing = store.get(key);
    if (!existing || existing.resetAt <= now) {
      const next = { count: 1, resetAt: now + windowMs };
      store.set(key, next);
      return next;
    }
    existing.count += 1;
    return existing;
  }

  async function incrementRedis(key) {
    const namespaced = `${prefix}:${key}`;
    const count = await redisClient.incr(namespaced);
    if (count === 1) {
      await redisClient.pexpire(namespaced, windowMs);
    }
    const ttl = await redisClient.pttl(namespaced);
    return {
      count,
      resetAt: Date.now() + (ttl > 0 ? ttl : windowMs),
    };
  }

  return async function rateLimitMiddleware(req, res, next) {
    try {
      const key = String(keyGenerator(req));
      const state = redisClient
        ? await incrementRedis(key)
        : await incrementMemory(key);

      const remaining = Math.max(0, max - state.count);
      const retryAfterSec = Math.max(1, Math.ceil((state.resetAt - Date.now()) / 1000));

      res.setHeader("X-RateLimit-Limit", String(max));
      res.setHeader("X-RateLimit-Remaining", String(remaining));

      if (state.count > max) {
        res.setHeader("Retry-After", String(retryAfterSec));
        return res.status(429).json({
          error: {
            code: "RATE_LIMIT_EXCEEDED",
            message: "Too many requests. Please try again later.",
            details: { retryAfterSeconds: retryAfterSec },
          },
        });
      }

      return next();
    } catch {
      // Fail open on transient store errors rather than taking down requests
      return next();
    }
  };
}
