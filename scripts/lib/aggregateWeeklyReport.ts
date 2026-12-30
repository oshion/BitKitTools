/**
 * Weekly Report Data Aggregator
 *
 * Pure function — no file system or network access.
 * Aggregates a list of ProcessedDay records into a WeeklyReportData summary
 * suitable for report generation.
 */

import type { ProcessedDay, ProcessedQuery } from '../process-analytics'
import type { ActionLog } from './detectStagnation'
import type { PageCtrSample } from './detectCtrAnomalies'
import {
  computeEngagementRates,
  summarizeClaritySignals,
  type PageEngagementRate,
  type ClarityIssueSummary,
} from './toolQualitySignals'

// ── Exported Types ────────────────────────────────────────────────────────────

export interface ZeroCtrPage {
  path: string
  impressions: number
}

export interface HighBouncePage {
  path: string
  bounceRate: number
  sessions: number
}

export interface CtrDeviation {
  path: string
  segmentType: 'country' | 'device'
  segment: string
  segmentCtr: number
  /** Query-level CTR of the whole page, so it is comparable with segmentCtr (not the page-level CTR) */
  overallCtr: number
  /** segmentCtr / overallCtr — less than 1 means under-performing in this segment */
  deviationRatio: number
}

export interface TopPerformingPage {
  path: string
  clicks: number
  impressions: number
  ctr: number
}

export interface QueryPositionChange {
  query: string
  page: string
  /** Impressions-weighted average position over the whole previous week */
  previousWeekPosition: number
  /** Impressions-weighted average position over the whole report week */
  thisWeekPosition: number
  /** previousWeekPosition - thisWeekPosition. Positive = rank improved (lower number = better) */
  positionChange: number
}

export interface WeeklyReportData {
  /** YYYY-MM-DD, earliest date in days */
  periodStart: string
  /** YYYY-MM-DD, latest date in days */
  periodEnd: string
  totals: { impressions: number; clicks: number; sessions: number }
  /** Pages with clicks > 0, top 5 by clicks desc — what's actually working */
  topPerformingPages: TopPerformingPage[]
  /** Pages with impressions > 0 but clicks === 0, top 10 by impressions desc */
  zeroCtrPages: ZeroCtrPage[]
  /** Pages with sessions >= 5 and bounceRate >= 50%, top 10 by bounceRate desc */
  highBouncePages: HighBouncePage[]
  /** Segments with significant CTR deviation from the page overall CTR */
  ctrDeviations: CtrDeviation[]
  /** Queries that rose most in rank week-over-week (positionChange desc, top 10). Empty without previous-week data. */
  risingQueries: QueryPositionChange[]
  /** Queries that fell most in rank (positionChange asc, top 10) */
  fallingQueries: QueryPositionChange[]
  /** input_enter engagement rate per page (sessions >= MIN_SESSIONS_FOR_ENGAGEMENT only), ascending — lowest engagement first */
  toolEngagement: PageEngagementRate[]
  /** Clarity UX-issue signals (dead/rage clicks, script errors, quickback), descending by affected row count */
  claritySignals: ClarityIssueSummary[]
}

/** Re-export for callers that only need the aggregated sample shape */
export type PageCtrSampleFromQueries = PageCtrSample

// ── Query Aggregation ─────────────────────────────────────────────────────────

/**
 * Aggregates a flat list of ProcessedQuery records (one row per
 * (query, page, country, device) combination) into a list of PageCtrSample
 * records keyed by (page, query).
 *
 * - impressions and clicks are summed across all country/device variants.
 * - avgPosition is the impressions-weighted average across variants.
 *   When total impressions is 0, avgPosition falls back to 0.
 *
 * This is the required pre-processing step before passing query data to
 * detectCtrAnomalies, because that function expects one record per
 * (page, query) pair.
 */
export function aggregateQueriesByPageAndQuery(queries: ProcessedQuery[]): PageCtrSample[] {
  type Accum = {
    impressions: number
    clicks: number
    weightedPositionSum: number
  }

  const map = new Map<string, Accum>()

  for (const q of queries) {
    const key = `${q.page}\x00${q.query}`
    const existing = map.get(key) ?? { impressions: 0, clicks: 0, weightedPositionSum: 0 }
    existing.impressions += q.impressions
    existing.clicks += q.clicks
    existing.weightedPositionSum += q.position * q.impressions
    map.set(key, existing)
  }

  const result: PageCtrSample[] = []
  for (const [key, acc] of map) {
    const sepIdx = key.indexOf('\x00')
    const page = key.slice(0, sepIdx)
    const query = key.slice(sepIdx + 1)
    const avgPosition = acc.impressions > 0 ? acc.weightedPositionSum / acc.impressions : 0
    result.push({
      page,
      query,
      impressions: acc.impressions,
      clicks: acc.clicks,
      avgPosition,
    })
  }

  return result
}

// ── Title Experiment Section ──────────────────────────────────────────────────

/**
 * Deterministically builds the `## 🔤 진행 중인 타이틀 실험` section from
 * the action log. Returns null when there are no title-experiment entries
 * (no section needed). This is NOT delegated to AI — built in code to
 * guarantee it appears whenever there are active experiments.
 *
 * @param now - Reference date for computing elapsed days (injectable for tests)
 */
export function buildTitleExperimentSection(
  actionLog: ActionLog,
  now: Date = new Date()
): string | null {
  const experiments = actionLog.actions.filter((a) => a.type === 'title-experiment')
  if (experiments.length === 0) return null

  const lines = experiments.map((entry) => {
    const deployDate = entry.deployedAt.slice(0, 10)
    const attempt =
      entry.attemptNumber !== undefined ? `${entry.attemptNumber}회차` : '회차 미상'

    let statusLabel: string
    if (!entry.status) {
      statusLabel = '재색인 대기 중'
    } else if (entry.status === 'in-progress') {
      const startMs = new Date(entry.cooldownStartedAt ?? entry.deployedAt).getTime()
      const daysDiff = Math.floor((now.getTime() - startMs) / (1000 * 60 * 60 * 24))
      statusLabel = `쿨다운 진행 중 (${daysDiff}일 경과)`
    } else {
      // 'kept' | 'rolled-back'
      statusLabel = entry.status
    }

    return `- ${entry.page}: 배포 ${deployDate}, ${attempt}, ${statusLabel}`
  })

  return `## 🔤 진행 중인 타이틀 실험\n\n${lines.join('\n')}`
}

// ── Constants ─────────────────────────────────────────────────────────────────

/** Minimum sessions required to include a page in highBouncePages */
const MIN_SESSIONS_FOR_BOUNCE = 5

/** Minimum bounce rate for a page to count as "high bounce" */
const MIN_HIGH_BOUNCE_RATE = 0.5

/** Minimum impressions for a segment to be considered in CTR deviation analysis */
const MIN_SEGMENT_IMPRESSIONS = 10

/** Deviation ratio threshold — include only if ratio < 0.5 or >= 2.0 */
const CTR_DEVIATION_LOWER = 0.5
const CTR_DEVIATION_UPPER = 2.0

/** How many top-performing pages to surface */
const TOP_PERFORMING_LIMIT = 5

// ── Main Function ─────────────────────────────────────────────────────────────

/**
 * Minimum impressions a (query, page) needs in BOTH weeks to appear in rising/falling
 * queries. Below this the weekly average position is a 1-2 sample number and rank
 * "changes" are noise.
 */
export const MIN_IMPRESSIONS_FOR_RANK_CHANGE = 3

/** Impressions-weighted average position per `${query}:::${page}` across all given days. */
function weeklyPositions(days: ProcessedDay[]): Map<string, { weightedSum: number; impressions: number }> {
  const acc = new Map<string, { weightedSum: number; impressions: number }>()
  for (const day of days) {
    for (const q of day.queries) {
      if (q.impressions <= 0) continue
      const key = `${q.query}:::${q.page}`
      const existing = acc.get(key) ?? { weightedSum: 0, impressions: 0 }
      existing.weightedSum += q.position * q.impressions
      existing.impressions += q.impressions
      acc.set(key, existing)
    }
  }
  return acc
}

/**
 * @param days          The report week's processed days
 * @param previousDays  The previous week's processed days — used only for week-over-week
 *                      rank changes (risingQueries/fallingQueries). Omit to skip them.
 */
export function aggregateWeeklyReport(
  days: ProcessedDay[],
  previousDays: ProcessedDay[] = []
): WeeklyReportData {
  // Sort days by date so "earliest" and "latest" are well-defined
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date))

  const periodStart = sorted[0]?.date ?? ''
  const periodEnd = sorted[sorted.length - 1]?.date ?? ''

  // ── Totals ─────────────────────────────────────────────────────────────────

  let totalImpressions = 0
  let totalClicks = 0
  let totalSessions = 0

  // Page-level accumulators (across all days)
  // Key: path
  const pageImpressions = new Map<string, number>()
  const pageClicks = new Map<string, number>()
  const pageSessions = new Map<string, number>()
  // bounceRate: accumulate as weighted sum (by sessions) then divide
  const pageBounceWeightedSum = new Map<string, number>()
  const pageBounceSessionSum = new Map<string, number>()
  const pageInputEnterCounts = new Map<string, number>()

  // Query/segment-level accumulators for CTR deviation
  // Key: `${path}::country::${country}` or `${path}::device::${device}`
  const segmentImpressions = new Map<string, number>()
  const segmentClicks = new Map<string, number>()
  // Baseline for segments. GSC hides rare queries, so query rows miss most page-level clicks
  // and a page-level baseline would make every segment look weak.
  const queryImpressions = new Map<string, number>()
  const queryClicks = new Map<string, number>()

  for (const day of sorted) {
    for (const page of day.pages) {
      totalSessions += page.sessions
      totalImpressions += page.gscImpressions
      totalClicks += page.gscClicks

      const prev = pageImpressions.get(page.path) ?? 0
      pageImpressions.set(page.path, prev + page.gscImpressions)

      const prevClicks = pageClicks.get(page.path) ?? 0
      pageClicks.set(page.path, prevClicks + page.gscClicks)

      const prevSessions = pageSessions.get(page.path) ?? 0
      pageSessions.set(page.path, prevSessions + page.sessions)

      const prevInputEnter = pageInputEnterCounts.get(page.path) ?? 0
      pageInputEnterCounts.set(page.path, prevInputEnter + (page.events['input_enter'] ?? 0))

      // Bounce rate: weight by sessions to handle multi-day accumulation
      if (page.bounceRate !== null && page.sessions > 0) {
        const prevBounceSum = pageBounceWeightedSum.get(page.path) ?? 0
        const prevBounceSessionSum = pageBounceSessionSum.get(page.path) ?? 0
        pageBounceWeightedSum.set(page.path, prevBounceSum + page.bounceRate * page.sessions)
        pageBounceSessionSum.set(page.path, prevBounceSessionSum + page.sessions)
      }
    }

    for (const q of day.queries) {
      queryImpressions.set(q.page, (queryImpressions.get(q.page) ?? 0) + q.impressions)
      queryClicks.set(q.page, (queryClicks.get(q.page) ?? 0) + q.clicks)

      // Accumulate by (path, country) and (path, device) segments
      const countryKey = `${q.page}::country::${q.country}`
      const deviceKey = `${q.page}::device::${q.device}`

      segmentImpressions.set(countryKey, (segmentImpressions.get(countryKey) ?? 0) + q.impressions)
      segmentClicks.set(countryKey, (segmentClicks.get(countryKey) ?? 0) + q.clicks)

      segmentImpressions.set(deviceKey, (segmentImpressions.get(deviceKey) ?? 0) + q.impressions)
      segmentClicks.set(deviceKey, (segmentClicks.get(deviceKey) ?? 0) + q.clicks)
    }
  }

  // ── Top Performing Pages ───────────────────────────────────────────────────

  const topPerformingPages: TopPerformingPage[] = []
  for (const [path, clicks] of pageClicks) {
    if (clicks <= 0) continue
    const impressions = pageImpressions.get(path) ?? 0
    const ctr = impressions > 0 ? clicks / impressions : 0
    topPerformingPages.push({ path, clicks, impressions, ctr })
  }
  topPerformingPages.sort((a, b) => b.clicks - a.clicks)
  const topPerformingTop5 = topPerformingPages.slice(0, TOP_PERFORMING_LIMIT)

  // ── Zero CTR Pages ─────────────────────────────────────────────────────────

  const zeroCtrPages: ZeroCtrPage[] = []
  for (const [path, impr] of pageImpressions) {
    const clicks = pageClicks.get(path) ?? 0
    if (impr > 0 && clicks === 0) {
      zeroCtrPages.push({ path, impressions: impr })
    }
  }
  zeroCtrPages.sort((a, b) => b.impressions - a.impressions)
  const zeroCtrTop10 = zeroCtrPages.slice(0, 10)

  // ── High Bounce Pages ──────────────────────────────────────────────────────

  const highBouncePages: HighBouncePage[] = []
  for (const [path, bounceSessionSum] of pageBounceSessionSum) {
    const sessions = pageSessions.get(path) ?? 0
    // Only include pages with enough total sessions to avoid noise
    if (sessions < MIN_SESSIONS_FOR_BOUNCE) continue

    const bounceWeightedSum = pageBounceWeightedSum.get(path) ?? 0
    if (bounceSessionSum === 0) continue

    const bounceRate = bounceWeightedSum / bounceSessionSum
    if (bounceRate < MIN_HIGH_BOUNCE_RATE) continue
    highBouncePages.push({ path, bounceRate, sessions })
  }
  highBouncePages.sort((a, b) => b.bounceRate - a.bounceRate)
  const highBounceTop10 = highBouncePages.slice(0, 10)

  // ── CTR Deviations ─────────────────────────────────────────────────────────

  const ctrDeviations: CtrDeviation[] = []

  for (const [key, segImpr] of segmentImpressions) {
    // Skip segments with insufficient impressions
    if (segImpr < MIN_SEGMENT_IMPRESSIONS) continue

    const segClicks = segmentClicks.get(key) ?? 0
    const segCtr = segImpr > 0 ? segClicks / segImpr : 0

    // Parse the key: `${path}::${segmentType}::${segment}`
    const firstSep = key.indexOf('::')
    const secondSep = key.indexOf('::', firstSep + 2)
    if (firstSep === -1 || secondSep === -1) continue

    const path = key.slice(0, firstSep)
    const segmentType = key.slice(firstSep + 2, secondSep) as 'country' | 'device'
    const segment = key.slice(secondSep + 2)

    // Overall query-level CTR for this page
    const pageImpr = queryImpressions.get(path) ?? 0
    const pageClk = queryClicks.get(path) ?? 0
    if (pageImpr === 0) continue

    const overallCtr = pageClk / pageImpr

    // Avoid division by zero
    if (overallCtr === 0) continue

    const deviationRatio = segCtr / overallCtr

    // Only include if deviation is significant
    if (deviationRatio < CTR_DEVIATION_LOWER || deviationRatio >= CTR_DEVIATION_UPPER) {
      ctrDeviations.push({
        path,
        segmentType,
        segment,
        segmentCtr: segCtr,
        overallCtr,
        deviationRatio,
      })
    }
  }

  // ── Rising / Falling Queries ───────────────────────────────────────────────

  let risingQueries: QueryPositionChange[] = []
  let fallingQueries: QueryPositionChange[] = []

  if (previousDays.length > 0) {
    const thisWeek = weeklyPositions(sorted)
    const previousWeek = weeklyPositions(previousDays)
    const positionChanges: QueryPositionChange[] = []

    for (const [key, curr] of thisWeek) {
      const prev = previousWeek.get(key)
      if (!prev) continue
      if (curr.impressions < MIN_IMPRESSIONS_FOR_RANK_CHANGE || prev.impressions < MIN_IMPRESSIONS_FOR_RANK_CHANGE) continue

      const sepIdx = key.indexOf(':::')
      const previousWeekPosition = prev.weightedSum / prev.impressions
      const thisWeekPosition = curr.weightedSum / curr.impressions
      positionChanges.push({
        query: key.slice(0, sepIdx),
        page: key.slice(sepIdx + 3),
        previousWeekPosition,
        thisWeekPosition,
        positionChange: previousWeekPosition - thisWeekPosition, // positive = rank improved
      })
    }

    // Rising: largest positionChange first (most improved)
    risingQueries = positionChanges
      .filter((q) => q.positionChange > 0)
      .sort((a, b) => b.positionChange - a.positionChange)
      .slice(0, 10)

    // Falling: smallest positionChange first (most degraded)
    fallingQueries = positionChanges
      .filter((q) => q.positionChange < 0)
      .sort((a, b) => a.positionChange - b.positionChange)
      .slice(0, 10)
  }

  // ── Tool quality signals ──────────────────────────────────────────────────

  const toolEngagement = computeEngagementRates(pageSessions, pageInputEnterCounts)
  const claritySignals = summarizeClaritySignals(sorted.map((day) => day.clarity))

  return {
    periodStart,
    periodEnd,
    totals: {
      impressions: totalImpressions,
      clicks: totalClicks,
      sessions: totalSessions,
    },
    topPerformingPages: topPerformingTop5,
    zeroCtrPages: zeroCtrTop10,
    highBouncePages: highBounceTop10,
    ctrDeviations,
    toolEngagement,
    claritySignals,
    risingQueries,
    fallingQueries,
  }
}
