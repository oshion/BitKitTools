import { LIGHTHOUSE_AUDIT_TOKEN } from '../../src/lib/utils/auditUserAgent'
import type { PageLighthouseScore } from './lighthouseThreshold'

/**
 * Lighthouse's default mobile user agent plus our audit token. Lighthouse 12 does not add
 * `Chrome-Lighthouse` itself, so without this the weekly audit loaded GA4/Clarity and
 * recorded one fake session per audited page (found in the 2026-11-16 report review).
 */
export const LIGHTHOUSE_AUDIT_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  `Chrome/136.0.0.0 Mobile Safari/537.36 ${LIGHTHOUSE_AUDIT_TOKEN}`

/**
 * Odd, so the median is a real run. With a single run, the first page audited on a fresh Actions
 * runner scored 58-73 while the same page scored 93-96 on every later run (checked 2026-12-30).
 */
const LIGHTHOUSE_RUNS_PER_PAGE = 3

/** Arguments for `npx lhci collect`. The command runs through a shell, so values with spaces are quoted. */
export function buildLhciCollectArgs(urls: readonly string[]): string[] {
  return [
    'lhci',
    'collect',
    // Prevent lhci from auto-loading the repo-root .lighthouserc.json (used by
    // test-gate.yml for staticDistDir-based PR audits). Without this flag, its
    // staticDistDir setting causes lhci to spin up an unrelated local static
    // server and merge that server's port into our production URLs
    // (observed as requests to "https://bitkittools.com:PORT/" that never load).
    '--no-lighthouserc',
    ...urls.map((url) => `--url=${url}`),
    `--numberOfRuns=${LIGHTHOUSE_RUNS_PER_PAGE}`,
    '--settings.onlyCategories=performance,accessibility,best-practices,seo',
    '--settings.chromeFlags=--no-sandbox --disable-gpu --disable-dev-shm-usage',
    `--settings.emulatedUserAgent="${LIGHTHOUSE_AUDIT_USER_AGENT}"`,
  ]
}

/** Median, taking the lower middle value for an even count so a score is never overstated. */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0
}

/** Collapses repeated audits into one score per page, using the median of each category. */
export function medianScoresByUrl(runs: readonly PageLighthouseScore[]): PageLighthouseScore[] {
  const runsByUrl = new Map<string, PageLighthouseScore[]>()
  for (const run of runs) {
    runsByUrl.set(run.url, [...(runsByUrl.get(run.url) ?? []), run])
  }

  return Array.from(runsByUrl, ([url, pageRuns]) => ({
    url,
    performance: median(pageRuns.map((r) => r.performance)),
    accessibility: median(pageRuns.map((r) => r.accessibility)),
    bestPractices: median(pageRuns.map((r) => r.bestPractices)),
    seo: median(pageRuns.map((r) => r.seo)),
  }))
}
