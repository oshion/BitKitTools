import { buildLhciCollectArgs, LIGHTHOUSE_AUDIT_USER_AGENT, medianScoresByUrl } from '../lighthouseAudit'
import { isAutomatedAuditUserAgent } from '../../../src/lib/utils/auditUserAgent'

describe('LIGHTHOUSE_AUDIT_USER_AGENT', () => {
  it('is recognized by the site as an automated audit (lighthouse 12 no longer adds the token itself)', () => {
    expect(isAutomatedAuditUserAgent(LIGHTHOUSE_AUDIT_USER_AGENT)).toBe(true)
  })

  it('still looks like the default mobile device Lighthouse emulates', () => {
    expect(LIGHTHOUSE_AUDIT_USER_AGENT).toMatch(/Android/)
    expect(LIGHTHOUSE_AUDIT_USER_AGENT).toMatch(/Mobile Safari/)
  })
})

describe('buildLhciCollectArgs', () => {
  const args = buildLhciCollectArgs(['https://bitkittools.com/', 'https://bitkittools.com/a/'])

  it('passes every URL and skips the repo lighthouserc', () => {
    expect(args).toContain('--url=https://bitkittools.com/')
    expect(args).toContain('--url=https://bitkittools.com/a/')
    expect(args).toContain('--no-lighthouserc')
  })

  it('quotes the audit user agent because the command runs through a shell', () => {
    expect(args).toContain(`--settings.emulatedUserAgent="${LIGHTHOUSE_AUDIT_USER_AGENT}"`)
  })

  it('audits every page three times so one cold first run cannot decide the score', () => {
    expect(args).toContain('--numberOfRuns=3')
  })
})

describe('medianScoresByUrl', () => {
  const run = (url: string, performance: number, seo = 100) => ({
    url,
    performance,
    accessibility: 100,
    bestPractices: 100,
    seo,
  })

  it('ignores a low cold-start run regardless of the order the runs are read in', () => {
    const cold = run('/', 58)
    const warm = [run('/', 95), run('/', 93)]
    expect(medianScoresByUrl([cold, ...warm])).toEqual([run('/', 93)])
    expect(medianScoresByUrl([...warm, cold])).toEqual([run('/', 93)])
  })

  it('takes the median per category and per page', () => {
    expect(
      medianScoresByUrl([
        run('/', 90, 80),
        run('/a/', 70),
        run('/', 95, 100),
        run('/', 100, 90),
        run('/a/', 72),
        run('/a/', 71),
      ])
    ).toEqual([run('/', 95, 90), run('/a/', 71)])
  })

  it('still reports a page when only some runs were readable (lower middle for an even count)', () => {
    expect(medianScoresByUrl([run('/', 60), run('/', 95)])).toEqual([run('/', 60)])
    expect(medianScoresByUrl([run('/', 95)])).toEqual([run('/', 95)])
    expect(medianScoresByUrl([])).toEqual([])
  })
})
