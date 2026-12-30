/**
 * Chooses which URLs check-indexing-status.ts inspects. Pages are served with a trailing slash
 * (next.config trailingSlash) and the slashless form is a 301, so inspecting it reports
 * "Page with redirect" or "URL is unknown to Google" even when the page is indexed.
 */

import type { ActionLog } from './detectStagnation'
import type { IndexingStatusMap } from './titleExperimentReindex'

const NEW_TOOL_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

export function withTrailingSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`
}

export interface SelectUrlsInput {
  existing: IndexingStatusMap
  tools: ReadonlyArray<{ category: string; slug: string; addedAt: string }>
  actionLog: ActionLog
  siteUrl: string
  now: Date
}

export function selectUrlsToCheck({ existing, tools, actionLog, siteUrl, now }: SelectUrlsInput): string[] {
  const selected = new Set<string>()
  const addBothLocales = (path: string): void => {
    selected.add(withTrailingSlash(`${siteUrl}${path}`))
    selected.add(withTrailingSlash(`${siteUrl}/ko${path}`))
  }

  // Rule 1: recently added tool pages
  for (const tool of tools) {
    if (now.getTime() - new Date(tool.addedAt).getTime() <= NEW_TOOL_DAYS * DAY_MS) {
      addBothLocales(`/${tool.category}/${tool.slug}`)
    }
  }

  // Rule 2: not indexed yet, or recorded under the redirecting slashless URL
  for (const [url, entry] of Object.entries(existing)) {
    if (entry.verdict !== 'PASS' || !url.endsWith('/')) selected.add(withTrailingSlash(url))
  }

  // Rule 3: title experiments waiting for a crawl after deployment
  for (const entry of actionLog.actions) {
    if (entry.type === 'title-experiment' && entry.cooldownStartedAt === undefined) {
      addBothLocales(entry.page)
    }
  }

  return [...selected]
}
