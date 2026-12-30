'use client'

import { useEffect, useRef, useState, useMemo, type ReactNode } from 'react'
import { useLocale } from 'next-intl'
import { AIRPORT_MCT_DATA } from '@/lib/config/airportMctData'
import type { ConnectionType } from '@/lib/config/airportMctData'
import {
  evaluateLayoverTime,
  type LayoverEvaluationResult,
  type LayoverVerdict,
} from '@/lib/utils/layoverCalculator'
import { useAnalyticsEvent } from '@/hooks/useAnalyticsEvent'

// ─────────────────────────────────────────────────────────────────────────────
// Static data
// ─────────────────────────────────────────────────────────────────────────────

const CONNECTION_TYPE_IDS: ConnectionType[] = [
  'domestic-domestic',
  'domestic-international',
  'international-domestic',
  'international-international',
]

const VERDICT_STYLES: Record<
  LayoverVerdict,
  { textClass: string; borderClass: string; badgeClass: string }
> = {
  comfortable: {
    textClass: 'text-white',
    borderClass: 'border-neutral-700',
    badgeClass: 'bg-neutral-800 text-neutral-300',
  },
  tight: {
    textClass: 'text-[#f59e0b]',
    borderClass: 'border-amber-900/50',
    badgeClass: 'bg-amber-950/30 text-amber-300',
  },
  'below-mct': {
    textClass: 'text-neutral-400',
    borderClass: 'border-neutral-800',
    badgeClass: 'bg-neutral-900 text-neutral-500',
  },
}

type Copy = {
  step1: string
  step2: string
  step3: string
  airportLabel: string
  airportPlaceholder: string
  noMatch: string
  notInDatabase: (code: ReactNode) => ReactNode
  connectionTypes: Record<ConnectionType, { label: string; desc: string }>
  hours: string
  minutes: string
  totalMinutes: (minutes: number) => string
  submit: string
  resultLabel: string
  verdictHeading: string
  verdicts: Record<LayoverVerdict, { label: string; sublabel: string }>
  availableMinutes: (minutes: number) => string
  recommendedMct: string
  mctMinutes: (minutes: number) => string
  generalDefault: string
  disclaimer: ReactNode
  source: string
  defaultSourceName: string
}

const COPY: Record<'en' | 'ko', Copy> = {
  en: {
    step1: 'Step 1 — Connecting Airport',
    step2: 'Step 2 — Connection Type',
    step3: 'Step 3 — Available Layover Time',
    airportLabel: 'Connecting airport',
    airportPlaceholder: 'Search airport (e.g. ICN, Incheon, Frankfurt…)',
    noMatch:
      'Airport not in database — enter the IATA code above and the general recommended MCT will be used.',
    notInDatabase: (code) => (
      <>
        {code} is not in our database — general industry-recommended MCT values will be used
        instead.
      </>
    ),
    connectionTypes: {
      'domestic-domestic': {
        label: 'Domestic → Domestic',
        desc: 'Both flights are domestic (within the same country)',
      },
      'domestic-international': {
        label: 'Domestic → International',
        desc: 'Arriving on a domestic flight, departing internationally',
      },
      'international-domestic': {
        label: 'International → Domestic',
        desc: 'Arriving from international, connecting to a domestic flight',
      },
      'international-international': {
        label: 'International → International',
        desc: 'Both flights are international',
      },
    },
    hours: 'Hours',
    minutes: 'Minutes',
    totalMinutes: (minutes) => `= ${minutes} min total`,
    submit: 'Check Connection Time',
    resultLabel: 'Connection time evaluation result',
    verdictHeading: 'Verdict',
    verdicts: {
      comfortable: {
        label: 'Comfortable',
        sublabel: 'You have a comfortable buffer above the minimum.',
      },
      tight: {
        label: 'Tight',
        sublabel: 'Meets the minimum, but leaves little margin for delays.',
      },
      'below-mct': {
        label: 'Below Minimum',
        sublabel:
          'Shorter than the recommended minimum connecting time. Consider more time if possible.',
      },
    },
    availableMinutes: (minutes) => `${minutes} min available`,
    recommendedMct: 'Recommended minimum connecting time:',
    mctMinutes: (minutes) => `${minutes} min`,
    generalDefault: 'General default',
    disclaimer: (
      <>
        This is a reference guide only. Actual transit time depends on terminal layout, queue
        lengths, and real-time conditions. Even a{' '}
        <strong className="text-neutral-400">&ldquo;Comfortable&rdquo;</strong> result does not
        guarantee you will make the connection.
      </>
    ),
    source: 'Source:',
    defaultSourceName: 'IATA Recommended Practice 1670 (general default)',
  },
  ko: {
    step1: '1단계 — 환승 공항',
    step2: '2단계 — 연결 유형',
    step3: '3단계 — 환승 가능 시간',
    airportLabel: '환승 공항',
    airportPlaceholder: '공항 검색 (예: ICN, 인천, 프랑크푸르트…)',
    noMatch:
      '데이터베이스에 없는 공항입니다. 위에 IATA 코드를 입력하면 일반 권장 MCT를 적용합니다.',
    notInDatabase: (code) => (
      <>{code} 공항은 데이터베이스에 없어 업계 일반 권장 MCT를 대신 적용합니다.</>
    ),
    connectionTypes: {
      'domestic-domestic': {
        label: '국내선 → 국내선',
        desc: '두 항공편 모두 같은 나라 안에서 운항',
      },
      'domestic-international': {
        label: '국내선 → 국제선',
        desc: '국내선으로 도착해 국제선으로 출발',
      },
      'international-domestic': {
        label: '국제선 → 국내선',
        desc: '국제선으로 도착해 국내선으로 출발',
      },
      'international-international': {
        label: '국제선 → 국제선',
        desc: '두 항공편 모두 국제선',
      },
    },
    hours: '시간',
    minutes: '분',
    totalMinutes: (minutes) => `= 총 ${minutes}분`,
    submit: '환승 시간 확인하기',
    resultLabel: '환승 시간 판정 결과',
    verdictHeading: '판정',
    verdicts: {
      comfortable: {
        label: '여유 있음',
        sublabel: '권장 최소 환승 시간보다 여유가 있습니다.',
      },
      tight: {
        label: '빡빡함',
        sublabel: '권장 최소 환승 시간은 넘지만, 지연에 대비할 여유가 적습니다.',
      },
      'below-mct': {
        label: 'MCT 미달',
        sublabel: '권장 최소 환승 시간보다 짧습니다. 가능하면 시간을 더 확보하세요.',
      },
    },
    availableMinutes: (minutes) => `환승 가능 시간 ${minutes}분`,
    recommendedMct: '권장 최소 환승 시간(MCT):',
    mctMinutes: (minutes) => `${minutes}분`,
    generalDefault: '일반 기본값',
    disclaimer: (
      <>
        참고용 정보입니다. 실제 환승에 걸리는 시간은 터미널 구조, 대기 줄, 당일 상황에 따라
        달라집니다. <strong className="text-neutral-400">&lsquo;여유 있음&rsquo;</strong>으로
        나오더라도 환승 성공을 보장하지 않습니다.
      </>
    ),
    source: '출처:',
    defaultSourceName: 'IATA 권고 사항 1670 (일반 기본값)',
  },
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

type FormState = {
  airportCode: string
  connectionType: ConnectionType
  hours: number
  minutes: number
}

const DEFAULT_FORM: FormState = {
  airportCode: '',
  connectionType: 'international-international',
  hours: 1,
  minutes: 30,
}

export default function LayoverConnectionCalculatorTool() {
  const locale = useLocale() === 'ko' ? 'ko' : 'en'
  const t = COPY[locale]
  const [form, setForm] = useState<FormState>(DEFAULT_FORM)
  const [query, setQuery] = useState('')
  const [showDropdown, setShowDropdown] = useState(false)
  const [result, setResult] = useState<LayoverEvaluationResult | null>(null)
  const { sendEvent } = useAnalyticsEvent()
  const inputEnteredRef = useRef<boolean>(false)

  useEffect(() => {
    sendEvent('tool_open')
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function fireInputEnterOnce() {
    if (!inputEnteredRef.current) {
      inputEnteredRef.current = true
      sendEvent('input_enter')
    }
  }

  // Filter airports by search query
  const filteredAirports = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return AIRPORT_MCT_DATA
    return AIRPORT_MCT_DATA.filter(
      (a) =>
        a.code.toLowerCase().includes(q) ||
        a.name.en.toLowerCase().includes(q) ||
        a.name.ko.toLowerCase().includes(q)
    )
  }, [query])

  const selectedAirport = AIRPORT_MCT_DATA.find((a) => a.code === form.airportCode)

  function handleAirportSelect(code: string) {
    fireInputEnterOnce()
    setForm((prev) => ({ ...prev, airportCode: code }))
    const airport = AIRPORT_MCT_DATA.find((a) => a.code === code)
    setQuery(airport ? `${airport.code} — ${airport.name[locale]}` : code)
    setShowDropdown(false)
    setResult(null)
  }

  function handleManualInput(value: string) {
    fireInputEnterOnce()
    // Allow free text entry for airports not in the database
    setQuery(value)
    // Extract potential IATA code (uppercase letters, 3 chars)
    const match = value.trim().toUpperCase().match(/^([A-Z]{3})/)
    // Clear the code when there is none, so a name typed in Korean is never evaluated
    // against the airport that was selected before it.
    setForm((prev) => ({ ...prev, airportCode: match?.[1] ?? '' }))
    setShowDropdown(true)
    setResult(null)
  }

  function handleCalculate() {
    const totalMinutes = form.hours * 60 + form.minutes
    const evaluation = evaluateLayoverTime({
      airportCode: form.airportCode,
      connectionType: form.connectionType,
      availableMinutes: totalMinutes,
    })
    setResult(evaluation)
    sendEvent('calculate')
  }

  const totalAvailableMinutes = form.hours * 60 + form.minutes
  const isInputValid = form.airportCode.trim().length >= 3 && totalAvailableMinutes > 0

  return (
    <div className="space-y-6">
      {/* Step 1: Airport */}
      <section className="rounded-lg bg-[#141414] border border-neutral-800 p-5 space-y-4">
        <h2 className="text-base font-medium text-neutral-400 uppercase tracking-wide">
          {t.step1}
        </h2>
        <div className="relative">
          <input
            type="text"
            value={query}
            onChange={(e) => handleManualInput(e.target.value)}
            onFocus={() => setShowDropdown(true)}
            onBlur={() => setTimeout(() => setShowDropdown(false), 150)}
            placeholder={t.airportPlaceholder}
            className="w-full rounded-lg bg-neutral-900 border border-neutral-800 px-4 py-3 text-base text-white placeholder:text-neutral-600 focus:outline-none focus:border-neutral-600"
            aria-label={t.airportLabel}
            aria-autocomplete="list"
          />
          {showDropdown && (
            <div className="absolute z-20 top-full mt-1 w-full rounded-lg border border-neutral-800 bg-[#141414] shadow-lg max-h-56 overflow-y-auto">
              {filteredAirports.length === 0 ? (
                <p className="px-4 py-3 text-base text-neutral-500">
                  {t.noMatch}
                </p>
              ) : (
                filteredAirports.map((a) => (
                  <button
                    key={a.code}
                    onMouseDown={() => handleAirportSelect(a.code)}
                    className="w-full text-left px-4 py-2.5 text-base text-neutral-300 hover:bg-neutral-800 transition-colors"
                  >
                    <span className="font-mono font-medium text-white">{a.code}</span>
                    <span className="ml-2 text-neutral-500">{a.name[locale]}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        {form.airportCode && !selectedAirport && form.airportCode.length >= 3 && (
          <p className="text-sm text-neutral-500 leading-relaxed">
            {t.notInDatabase(
              <span className="text-amber-400 font-medium">{form.airportCode}</span>
            )}
          </p>
        )}
      </section>

      {/* Step 2: Connection type */}
      <section className="rounded-lg bg-[#141414] border border-neutral-800 p-5 space-y-4">
        <h2 className="text-base font-medium text-neutral-400 uppercase tracking-wide">
          {t.step2}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {CONNECTION_TYPE_IDS.map((id) => (
            <button
              key={id}
              onClick={() => {
                fireInputEnterOnce()
                setForm((prev) => ({ ...prev, connectionType: id }))
                setResult(null)
              }}
              className={`text-left rounded-lg border px-4 py-3 text-base transition-colors ${
                form.connectionType === id
                  ? 'border-[#f59e0b] bg-amber-950/20 text-white'
                  : 'border-neutral-800 bg-neutral-900 text-neutral-300 hover:border-neutral-700'
              }`}
            >
              <span className="block font-medium">{t.connectionTypes[id].label}</span>
              <span className="text-sm text-neutral-500">{t.connectionTypes[id].desc}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Step 3: Available time */}
      <section className="rounded-lg bg-[#141414] border border-neutral-800 p-5 space-y-4">
        <h2 className="text-base font-medium text-neutral-400 uppercase tracking-wide">
          {t.step3}
        </h2>
        <div className="flex items-end gap-3">
          <div className="space-y-1.5">
            <label className="text-sm text-neutral-500">{t.hours}</label>
            <input
              type="number"
              min={0}
              max={24}
              value={form.hours}
              onChange={(e) => {
                fireInputEnterOnce()
                setForm((prev) => ({ ...prev, hours: Math.max(0, Math.min(24, Number(e.target.value))) }))
                setResult(null)
              }}
              className="w-20 rounded-lg bg-neutral-900 border border-neutral-800 px-3 py-2.5 text-base text-white text-center focus:outline-none focus:border-neutral-600"
              aria-label={t.hours}
            />
          </div>
          <span className="text-neutral-600 pb-2.5 text-lg">:</span>
          <div className="space-y-1.5">
            <label className="text-sm text-neutral-500">{t.minutes}</label>
            <input
              type="number"
              min={0}
              max={59}
              value={form.minutes}
              onChange={(e) => {
                fireInputEnterOnce()
                setForm((prev) => ({ ...prev, minutes: Math.max(0, Math.min(59, Number(e.target.value))) }))
                setResult(null)
              }}
              className="w-20 rounded-lg bg-neutral-900 border border-neutral-800 px-3 py-2.5 text-base text-white text-center focus:outline-none focus:border-neutral-600"
              aria-label={t.minutes}
            />
          </div>
          <span className="text-neutral-500 text-sm pb-2.5 ml-1">
            {t.totalMinutes(totalAvailableMinutes)}
          </span>
        </div>
      </section>

      {/* Calculate button */}
      <button
        onClick={handleCalculate}
        disabled={!isInputValid}
        className="w-full px-4 py-3 rounded-lg bg-white text-black text-base font-medium hover:bg-neutral-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {t.submit}
      </button>

      {/* Result */}
      {result !== null && (
        <div
          className={`rounded-lg border p-5 space-y-4 ${VERDICT_STYLES[result.verdict].borderClass} bg-[#141414]`}
          role="region"
          aria-label={t.resultLabel}
        >
          {/* Verdict headline */}
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm text-neutral-500 uppercase tracking-wide">{t.verdictHeading}</p>
              <p className={`text-4xl font-bold ${VERDICT_STYLES[result.verdict].textClass}`}>
                {t.verdicts[result.verdict].label}
              </p>
            </div>
            <span
              className={`mt-1 shrink-0 px-2 py-1 rounded text-sm font-medium ${VERDICT_STYLES[result.verdict].badgeClass}`}
            >
              {t.availableMinutes(totalAvailableMinutes)}
            </span>
          </div>

          {/* Sublabel */}
          <p className="text-base text-neutral-400 leading-relaxed">
            {t.verdicts[result.verdict].sublabel}
          </p>

          {/* MCT reference */}
          <div className="border-t border-neutral-800 pt-4 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm text-neutral-500">
                {t.recommendedMct}
              </span>
              <span className="text-base font-semibold text-neutral-300">
                {t.mctMinutes(result.mctMinutes)}
              </span>
              {!result.isKnownAirport && (
                <span className="px-2 py-0.5 rounded text-sm bg-neutral-800 text-neutral-500">
                  {t.generalDefault}
                </span>
              )}
            </div>

            {/* Mandatory disclaimer */}
            <p className="text-sm text-neutral-500 leading-relaxed">
              {t.disclaimer}
            </p>

            {/* Source */}
            {result.isKnownAirport && selectedAirport ? (
              <p className="text-sm text-neutral-600">
                {t.source}{' '}
                <a
                  href={selectedAirport.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-neutral-500 hover:text-neutral-400 underline underline-offset-2 transition-colors"
                >
                  {selectedAirport.sourceName[locale]}
                </a>
              </p>
            ) : (
              <p className="text-sm text-neutral-600">
                {t.source}{' '}
                <a
                  href="https://www.iata.org/en/publications/manuals/station-standard-minimum-connecting-time-mct/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-neutral-500 hover:text-neutral-400 underline underline-offset-2 transition-colors"
                >
                  {t.defaultSourceName}
                </a>
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
