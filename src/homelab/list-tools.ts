#!/usr/bin/env bun
/**
 * Print the names of the tools the agent would get, one per line, without calling a model
 * or any API (homelab#906 M-4). The deploy asserts on this list: with DEXTER_PUBLIC_GATEWAY=1,
 * no browser, file, cron, subagent or memory tools.
 */
import { getToolRegistry } from '../tools/registry.js';
import { getSetting } from '../utils/config.js';

const model = process.env.DEXTER_MODEL?.trim() || getSetting('modelId', 'go:glm-5.3-flash');
for (const t of getToolRegistry(model)) console.log(t.name);
// The order web_search tries its providers in (homelab#1186 M-1): the deploy checks the home search front is first
const providers = [
  ['rustxng', 'RUSTXNG_URL'], ['exa', 'EXASEARCH_API_KEY'], ['perplexity', 'PERPLEXITY_API_KEY'],
  ['tavily', 'TAVILY_API_KEY'], ['langsearch', 'LANGSEARCH_API_KEY'],
].filter(([, env]) => process.env[env]).map(([id]) => id);
const preferred = getSetting<string | undefined>('webSearchPreferredProvider', undefined);
const ordered = preferred ? [...providers.filter((p) => p === preferred), ...providers.filter((p) => p !== preferred)] : providers;
console.log(`web_search.providers=${ordered.join(',')}`);
process.exit(0);
