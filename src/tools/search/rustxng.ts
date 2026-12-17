import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import { formatToolResult } from '../types.js';
import { logger } from '../../utils/logger.js';

/**
 * homelab: the home search front (RustXNG on VM181, mhcp0001/homelab-infrastructure#1168).
 * Enabled only when RUSTXNG_URL is set (e.g. http://192.168.181.181). No key.
 * - Asks only GET /search with named engines (RUSTXNG_ENGINES, default "bing Japan,naver").
 *   RustXNG silently falls back to every engine when a name is unknown, which floods results with
 *   unrelated dictionary / developer pages, so the engines are always named.
 * - Never follows redirects. Words starting with "!" (engine switches and redirects) are dropped.
 */
const DEFAULT_ENGINES = 'bing Japan,naver';
const MAX_RESULTS = 8;
const TIMEOUT_MS = 45_000;

interface RustxngResult {
  title?: string;
  url?: string;
  content?: string;
  publishedDate?: string | null;
  engines?: string[];
}

export function buildRustxngUrl(base: string, query: string, engines: string): string {
  const q = query
    .split(/\s+/)
    .filter((w) => w && !w.startsWith('!'))
    .join(' ');
  const params = new URLSearchParams({ q, format: 'json', engines });
  return `${base.replace(/\/+$/, '')}/search?${params.toString()}`;
}

export async function searchRustxng(query: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const base = process.env.RUSTXNG_URL;
  if (!base) throw new Error('RUSTXNG_URL is not set');
  const engines = process.env.RUSTXNG_ENGINES || DEFAULT_ENGINES;
  const url = buildRustxngUrl(base, query, engines);
  const res = await fetchImpl(url, {
    redirect: 'manual',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status !== 200) {
    throw new Error(`HTTP ${res.status}${res.status === 429 ? ' (rate limited, wait a minute)' : ''}`);
  }
  const body = (await res.json()) as { results?: RustxngResult[]; unresponsive_engines?: [string, string][] };
  // The answer is text written by strangers: keep it short and typed (homelab#1186 L-4)
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v : '').slice(0, max);
  const results = (Array.isArray(body.results) ? body.results : [])
    .map((r) => ({
      title: str(r.title, 200),
      url: str(r.url, 2048),
      content: str(r.content, 400),
      publishedDate: str(r.publishedDate, 40) || null,
      engines: (Array.isArray(r.engines) ? r.engines : []).map((e) => str(e, 40)).slice(0, 8),
    }))
    .filter((r) => /^https?:\/\//.test(r.url))
    .slice(0, MAX_RESULTS);
  const unresponsive = (Array.isArray(body.unresponsive_engines) ? body.unresponsive_engines : [])
    .slice(0, 20)
    .map((e) => (Array.isArray(e) ? `${str(e[0], 40)}: ${str(e[1], 80)}` : ''));
  return formatToolResult(
    { results, unresponsive_engines: unresponsive },
    results.map((r) => r.url).filter(Boolean),
  );
}

export const rustxngSearch = new DynamicStructuredTool({
  name: 'web_search',
  description:
    'Search the web for current information on any topic. Returns relevant search results with URLs and content snippets.',
  schema: z.object({
    query: z.string().describe('The search query to look up on the web'),
  }),
  func: async (input) => {
    try {
      return await searchRustxng(input.query);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error(`[RustXNG] error: ${message}`);
      throw new Error(`[RustXNG] ${message}`);
    }
  },
});
