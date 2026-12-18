// Sliding-window rate limiter keyed by client IP. In-memory per process,
// which is the right granularity for the single-instance desk deployment
// (and each serverless instance still bounds abuse from one source).
// A limit of 0 disables limiting.
export function envLimit(name, fallback) {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

export function createRateLimiter(windowMs) {
  const hits = new Map();
  const prune = (key, now) => {
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length) hits.set(key, list);
    else hits.delete(key);
    return list;
  };
  return {
    // True when the key has already reached the limit in this window.
    limited(key, limit) {
      if (!limit) return false;
      return prune(key, Date.now()).length >= limit;
    },
    record(key) {
      const now = Date.now();
      const list = prune(key, now);
      list.push(now);
      hits.set(key, list);
      // Bound memory if many distinct IPs show up.
      if (hits.size > 10000) {
        for (const k of hits.keys()) {
          prune(k, now);
          if (hits.size <= 10000) break;
        }
      }
    },
    clear(key) {
      hits.delete(key);
    },
  };
}

export const clientKey = (req) =>
  req.ip || req.socket?.remoteAddress || "unknown";
