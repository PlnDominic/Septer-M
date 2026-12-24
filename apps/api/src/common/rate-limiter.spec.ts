import { fakeHttp } from '../fake-http.testing';
import { HttpService } from './http.service';
import { RateLimiter, clientIp } from './rate-limiter';

const make = (handler?: Parameters<typeof fakeHttp>[0]) => {
  const http = fakeHttp(handler);
  return { limiter: new RateLimiter(http.service as unknown as HttpService), http };
};
const blocked = expect.objectContaining({ status: 429 });

describe('RateLimiter (in memory)', () => {
  it('allows up to the limit then blocks with 429', async () => {
    const { limiter } = make();
    for (let i = 0; i < 3; i++) await limiter.check('track', '1.1.1.1', 3, 60_000, 1000);
    await expect(limiter.check('track', '1.1.1.1', 3, 60_000, 1000)).rejects.toEqual(blocked);
  });
  it('counts each client and each bucket separately', async () => {
    const { limiter } = make();
    for (let i = 0; i < 3; i++) await limiter.check('track', 'a', 3, 60_000, 0);
    await expect(limiter.check('track', 'b', 3, 60_000, 0)).resolves.toBeUndefined();
    await expect(limiter.check('promo', 'a', 3, 60_000, 0)).resolves.toBeUndefined();
  });
  it('starts a fresh window after the time is up', async () => {
    const { limiter } = make();
    for (let i = 0; i < 3; i++) await limiter.check('t', 'a', 3, 1000, 0);
    await expect(limiter.check('t', 'a', 3, 1000, 1001)).resolves.toBeUndefined();
  });
  it('reads the client address from x-forwarded-for', () => {
    expect(clientIp({ headers: { 'x-forwarded-for': '9.9.9.9, 10.0.0.1' }, ip: '127.0.0.1' } as never)).toBe('9.9.9.9');
    expect(clientIp({ headers: {}, ip: '127.0.0.1' } as never)).toBe('127.0.0.1');
  });
});

describe('RateLimiter (shared, Upstash)', () => {
  beforeEach(() => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://rl.upstash.test/';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'tok';
  });
  afterEach(() => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });

  it('counts in Redis, sets the window once, and blocks past the limit', async () => {
    const counts = new Map<string, number>();
    const { limiter, http } = make((c) => {
      const [[, key]] = c.body as unknown as [string, string][];
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { body: [{ result: counts.get(key) }, { result: counts.get(key) === 1 ? 1 : 0 }] };
    });
    for (let i = 0; i < 2; i++) await limiter.check('promo', '2.2.2.2', 2, 60_000);
    await expect(limiter.check('promo', '2.2.2.2', 2, 60_000)).rejects.toEqual(blocked);
    await expect(limiter.check('promo', '3.3.3.3', 2, 60_000)).resolves.toBeUndefined();
    const first = http.calls[0];
    expect(first.url).toBe('https://rl.upstash.test/pipeline');
    expect(first.headers.Authorization).toBe('Bearer tok');
    expect(first.body).toEqual([['INCR', 'rl:promo:2.2.2.2'], ['PEXPIRE', 'rl:promo:2.2.2.2', '60000', 'NX']]);
  });

  it('shares the count between instances (the point of using Redis)', async () => {
    const counts = new Map<string, number>();
    const handler = (c: { body: unknown }) => {
      const [[, key]] = c.body as [string, string][];
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return { body: [{ result: counts.get(key) }, { result: 0 }] };
    };
    const a = make(handler).limiter;
    const b = make(handler).limiter;
    await a.check('track', 'ip', 2, 60_000);
    await b.check('track', 'ip', 2, 60_000);
    await expect(a.check('track', 'ip', 2, 60_000)).rejects.toEqual(blocked);
  });

  it('falls back to the in-memory count when Upstash fails, and never blocks on its own outage', async () => {
    const { limiter } = make(() => ({ status: 500, body: { error: 'down' } }));
    await expect(limiter.check('x', 'a', 1, 60_000, 0)).resolves.toBeUndefined();
    await expect(limiter.check('x', 'a', 1, 60_000, 0)).rejects.toEqual(blocked);
  });

  it('falls back when Upstash returns an error result', async () => {
    const { limiter } = make(() => ({ body: [{ error: 'WRONGPASS' }, { error: 'WRONGPASS' }] }));
    await expect(limiter.check('x', 'b', 5, 60_000)).resolves.toBeUndefined();
  });
});
