import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { HttpService } from './http.service';

/** First address in x-forwarded-for (set by Vercel's proxy), else the socket address. */
export function clientIp(req: FastifyRequest): string {
  const fwd = req.headers['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
  return first || req.ip || 'unknown';
}

const tooMany = () =>
  new HttpException({ code: 'RATE_LIMITED', message: 'Too many attempts. Please wait a minute and try again.' }, HttpStatus.TOO_MANY_REQUESTS);

/**
 * Fixed-window limiter for public endpoints that could be abused (order lookup, promo guessing, signups).
 *
 * With UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN set, counts are shared by every serverless instance,
 * so the limit is real. Without them (or if Upstash is unreachable) it counts in memory instead: each warm
 * instance counts separately, which blunts casual abuse but is not a guarantee. It never blocks a shopper
 * because the limiter itself is down.
 */
@Injectable()
export class RateLimiter {
  private readonly log = new Logger(RateLimiter.name);
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly http: HttpService) {}

  async check(bucket: string, key: string, limit: number, windowMs: number, now = Date.now()): Promise<void> {
    const shared = await this.sharedCount(`${bucket}:${key}`, windowMs);
    if (shared !== null) {
      if (shared > limit) throw tooMany();
      return;
    }
    this.checkMemory(bucket, key, limit, windowMs, now);
  }

  /** Increments the shared counter and returns it, or null when Upstash is not configured or fails. */
  private async sharedCount(id: string, windowMs: number): Promise<number | null> {
    const url = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, '');
    const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
    if (!url || !token) return null;
    const redisKey = `rl:${id}`;
    try {
      const res = await this.http.fetch(
        `${url}/pipeline`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          // INCR then set the window length only on the first hit, in one round trip.
          body: JSON.stringify([['INCR', redisKey], ['PEXPIRE', redisKey, String(windowMs), 'NX']]),
        },
        2_000,
      );
      if (!res.ok) throw new Error(`Upstash replied ${res.status}`);
      const out = (await res.json()) as { result?: unknown; error?: string }[];
      const count = Number(out?.[0]?.result);
      if (!Number.isFinite(count) || out?.[0]?.error) throw new Error(out?.[0]?.error ?? 'unexpected reply');
      return count;
    } catch (e) {
      this.log.warn(`Shared rate limit unavailable, using the in-memory count: ${e instanceof Error ? e.message : e}`);
      return null;
    }
  }

  private checkMemory(bucket: string, key: string, limit: number, windowMs: number, now: number): void {
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
    const id = `${bucket}:${key}`;
    const entry = this.hits.get(id);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(id, { count: 1, resetAt: now + windowMs });
      return;
    }
    entry.count += 1;
    if (entry.count > limit) throw tooMany();
  }
}
