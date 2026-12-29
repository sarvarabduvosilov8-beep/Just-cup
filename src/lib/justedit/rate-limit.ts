// Pure sliding-window rate limit math, shared by server routes and tests.
export type RateLimitDecision = {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
  kept: number[];
};

export function decideRateLimit(
  timestamps: readonly number[],
  now: number,
  limit: number,
  windowMs: number,
): RateLimitDecision {
  const cutoff = now - Math.max(0, windowMs);
  const kept = timestamps.filter((time) => Number.isFinite(time) && time > cutoff && time <= now).slice(-limit);
  if (kept.length >= limit) {
    const oldest = kept[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs: Math.max(0, oldest + windowMs - now),
      kept,
    };
  }
  return {
    allowed: true,
    remaining: limit - kept.length - 1,
    retryAfterMs: 0,
    kept: [...kept, now],
  };
}
