/**
 * @jest-environment node
 */
// Real errors found while reviewing the 2026-12-28 weekly report.
import type { ProcessedDay } from '../../process-analytics'
import type { ActionLog } from '../detectStagnation'
import { aggregateWeeklyReport } from '../aggregateWeeklyReport'
import { validateClaims, type ReportClaim } from '../reportClaims'
import type { ReportFact } from '../reportFacts'
import { selectUrlsToCheck, withTrailingSlash } from '../indexingUrls'
import { buildDeployedChangesSection } from '../specHistorySection'
import { buildImprovementSpecPrompt } from '../../generate-improvement-spec'

const facts: ReportFact[] = [
  { id: 'clicks', text: '', values: [2, 5], subjects: [], sample: 'small' },
  { id: 'count', text: '', values: [16, 24], subjects: [], sample: 'usable' },
  { id: 'clarity', text: '', values: [2], subjects: [], sample: 'small', tags: ['url-level'] },
]

function ruleFor(text: string, evidence: string): string | undefined {
  const claim: ReportClaim = { section: 'ideas', kind: 'observation', text, evidence: [evidence] }
  return validateClaims([claim], facts).rejected[0]?.rule
}

describe('validateClaims — false positives', () => {
  it.each([
    ['검색 클릭이 2건에서 5건으로 늘었으나 추세로 단정하기는 어렵다.', 'clicks'],
    ['검색 클릭이 2건에서 5건으로 늘었으나 추세로 단정하기는 이르다.', 'clicks'],
    ['클릭 5건은 소표본이라 뚜렷한 성장 추세로 보기는 어렵다.', 'clicks'],
    ['정리 후보 16개는 GA4 데이터를 반영해 재평가할 시점이다.', 'count'],
    ['tool 24개로 계산기/도구 자체를 찾고 있다.', 'count'],
    ['어떤 요소에서 발생했는지 알 수 없어 특정 UI 결함으로 단정할 수 없다.', 'clarity'],
    ['DeadClick 2건만으로는 실제 UX 결함인지 단정할 근거가 부족하다.', 'clarity'],
  ])('keeps: %s', (text, evidence) => {
    expect(ruleFor(text, evidence)).toBeUndefined()
  })

  it.each([
    ['클릭이 2건에서 5건으로 급증했다.', 'clicks', 'R5'],
    ['정리 후보는 4개다.', 'count', 'R2'],
    ['/의 정리 후보는 16개다.', 'count', 'R3'],
    ['공유 기능이 고장이며 원인은 알 수 없다.', 'clarity', 'R4'],
    ['버그가 있다. 다만 결함으로 단정할 수 없다.', 'clarity', 'R4'],
  ])('still removes: %s', (text, evidence, rule) => {
    expect(ruleFor(text, evidence)).toBe(rule)
  })
})

describe('ctrDeviations', () => {
  const row = { query: 'q', page: '/a/', country: 'usa', position: 5 }
  const day = (queries: ProcessedDay['queries']): ProcessedDay => ({
    date: '2026-12-19',
    // GSC hides rare queries, so the page has clicks that no query row shows.
    pages: [
      { path: '/a/', sessions: 0, events: {}, gscImpressions: 382, gscClicks: 2, gscAvgPosition: 12, bounceRate: null },
    ],
    queries,
    clarity: null,
  })

  it('does not call a segment weak when the page clicks are only hidden from query rows', () => {
    const result = aggregateWeeklyReport([day([{ ...row, device: 'MOBILE', impressions: 20, clicks: 0 }])])
    expect(result.ctrDeviations).toEqual([])
  })

  it('compares a segment with the same query-level data', () => {
    const result = aggregateWeeklyReport([
      day([
        { ...row, device: 'MOBILE', impressions: 50, clicks: 0 },
        { ...row, device: 'DESKTOP', impressions: 50, clicks: 5 },
      ]),
    ])
    expect(result.ctrDeviations.find((d) => d.segment === 'MOBILE')?.overallCtr).toBeCloseTo(0.05)
  })
})

describe('indexing URLs', () => {
  const now = new Date('2026-12-30T00:00:00Z')
  const site = 'https://bitkittools.com'

  it('adds one trailing slash', () => {
    expect(withTrailingSlash(`${site}/a/b`)).toBe(`${site}/a/b/`)
    expect(withTrailingSlash(`${site}/a/b/`)).toBe(`${site}/a/b/`)
  })

  it('checks canonical URLs for new tools, old records and title experiments', () => {
    const old = { verdict: 'PASS', coverageState: 'x', lastCheckedAt: 'x' }
    const actionLog: ActionLog = {
      actions: [{ id: '1', type: 'title-experiment', page: '/beer/x/', deployedAt: '2026-12-01', description: '' }],
    }
    const urls = selectUrlsToCheck({
      existing: {
        [`${site}/old/redirect`]: old,
        [`${site}/old/pass/`]: old,
        [`${site}/old/fail/`]: { ...old, verdict: 'NEUTRAL' },
      },
      tools: [
        { category: 'travel', slug: 'new', addedAt: '2026-12-20' },
        { category: 'travel', slug: 'aged', addedAt: '2026-07-20' },
      ],
      actionLog,
      siteUrl: site,
      now,
    })
    expect(urls.sort()).toEqual(
      ['/travel/new/', '/ko/travel/new/', '/old/redirect/', '/old/fail/', '/beer/x/', '/ko/beer/x/']
        .map((path) => site + path)
        .sort(),
    )
  })
})

describe('deployed changes in spec prompts', () => {
  const log: ActionLog = {
    actions: [
      {
        id: '1',
        type: 'content-update',
        page: '/travel/layover/',
        deployedAt: '2026-11-19T02:36:55Z',
        description: 'EN title rewrite',
        status: 'no-improvement',
      },
      { id: '2', type: 'content-update', page: '/other/', deployedAt: '2026-11-01', description: 'other change' },
    ],
  }

  it('lists only changes to the page, with date and result', () => {
    const section = buildDeployedChangesSection(log, '/travel/layover/')
    expect(section).toContain('2026-11-19')
    expect(section).toContain('EN title rewrite')
    expect(section).toContain('효과 없음')
    expect(section).not.toContain('other change')
  })

  it('is empty when nothing was deployed', () => {
    expect(buildDeployedChangesSection(log, '/none/')).toBe('')
  })

  it('reaches the improvement prompt', () => {
    const candidate = { page: '/travel/layover/', reason: 'r', evidence: 'e' }
    expect(buildImprovementSpecPrompt(candidate as never, '', log)).toContain('EN title rewrite')
  })
})
