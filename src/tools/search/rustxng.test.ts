import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { buildRustxngUrl, searchRustxng } from './rustxng.js';

let server: ReturnType<typeof Bun.serve>;
let seen: URL | undefined;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    fetch(req) {
      seen = new URL(req.url);
      if (seen.searchParams.get('q') === 'redirect') return Response.redirect('http://example.com/', 302);
      if (seen.searchParams.get('q') === 'busy') return new Response('', { status: 429 });
      if (seen.searchParams.get('q') === 'odd') {
        return Response.json({
          results: [
            { title: 'y'.repeat(500), url: 'javascript:alert(1)', content: 3 },
            { title: 5, url: 'https://ok.example/', content: null, engines: 'naver' },
          ],
          unresponsive_engines: 'x',
        });
      }
      return Response.json({
        results: Array.from({ length: 12 }, (_, i) => ({
          title: `t${i}`, url: `https://e.example/${i}`, content: 'x'.repeat(1000), engines: ['naver'],
        })),
        unresponsive_engines: [['yahoo', 'Timeout']],
      });
    },
  });
  process.env.RUSTXNG_URL = `http://127.0.0.1:${server.port}/`;
  delete process.env.RUSTXNG_ENGINES;
});

afterAll(() => {
  server.stop(true);
  delete process.env.RUSTXNG_URL;
});

describe('rustxng search', () => {
  test('names the engines and drops ! words', () => {
    const u = new URL(buildRustxngUrl('http://h/', '!mdn 日銀 !! 利上げ', 'bing Japan,naver'));
    expect(u.pathname).toBe('/search');
    expect(u.searchParams.get('q')).toBe('日銀 利上げ');
    expect(u.searchParams.get('engines')).toBe('bing Japan,naver');
    expect(u.searchParams.get('format')).toBe('json');
  });

  test('trims to 8 results with short snippets and reports silent engines', async () => {
    const out = JSON.parse(await searchRustxng('日銀'));
    expect(seen?.searchParams.get('engines')).toBe('bing Japan,naver');
    expect(out.data.results).toHaveLength(8);
    expect(out.data.results[0].content).toHaveLength(400);
    expect(out.data.unresponsive_engines).toEqual(['yahoo: Timeout']);
    expect(out.sourceUrls).toHaveLength(8);
  });

  test('keeps odd answers short and typed', async () => {
    const out = JSON.parse(await searchRustxng('odd'));
    expect(out.data.results).toEqual([
      { title: '', url: 'https://ok.example/', content: '', publishedDate: null, engines: [] },
    ]);
    expect(out.data.unresponsive_engines).toEqual([]);
  });

  test('does not follow redirects', async () => {
    await expect(searchRustxng('redirect')).rejects.toThrow('HTTP 302');
  });

  test('reports the rate limit', async () => {
    await expect(searchRustxng('busy')).rejects.toThrow('HTTP 429 (rate limited');
  });
});
