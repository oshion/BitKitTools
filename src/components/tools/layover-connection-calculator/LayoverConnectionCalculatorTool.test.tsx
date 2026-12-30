import React from 'react'
import { render, fireEvent } from '@testing-library/react'
import LayoverConnectionCalculatorTool from './LayoverConnectionCalculatorTool'

let mockLocale = 'en'
jest.mock('next-intl', () => ({
  useLocale: () => mockLocale,
}))

function setupGtag() {
  const mockGtag = jest.fn()
  Object.defineProperty(window, 'gtag', {
    value: mockGtag,
    writable: true,
    configurable: true,
  })
  return mockGtag
}

afterEach(() => {
  mockLocale = 'en'
  Object.defineProperty(window, 'gtag', {
    value: undefined,
    writable: true,
    configurable: true,
  })
})

describe('LayoverConnectionCalculatorTool — input_enter event', () => {
  it('fires input_enter exactly once on first airport search input', () => {
    const mockGtag = setupGtag()
    const { getByLabelText } = render(<LayoverConnectionCalculatorTool />)

    const airportInput = getByLabelText('Connecting airport')
    fireEvent.change(airportInput, { target: { value: 'ICN' } })

    const inputEnterCalls = mockGtag.mock.calls.filter(
      (c: unknown[]) => c[1] === 'input_enter'
    )
    expect(inputEnterCalls).toHaveLength(1)
    expect(inputEnterCalls[0]).toEqual(['event', 'input_enter', {}])
  })

  it('does not fire input_enter again on subsequent input changes', () => {
    const mockGtag = setupGtag()
    const { getByLabelText } = render(<LayoverConnectionCalculatorTool />)

    const airportInput = getByLabelText('Connecting airport')
    fireEvent.change(airportInput, { target: { value: 'ICN' } })
    fireEvent.change(airportInput, { target: { value: 'NRT' } })

    const hoursInput = getByLabelText('Hours')
    fireEvent.change(hoursInput, { target: { value: '2' } })

    const inputEnterCalls = mockGtag.mock.calls.filter(
      (c: unknown[]) => c[1] === 'input_enter'
    )
    expect(inputEnterCalls).toHaveLength(1)
  })
})

/** Visible text plus placeholders and aria-labels, with IATA codes and proper names removed. */
function readableText(container: HTMLElement): string {
  const attributes = Array.from(container.querySelectorAll('[aria-label], [placeholder]')).flatMap(
    (el) => [el.getAttribute('aria-label') ?? '', el.getAttribute('placeholder') ?? '']
  )
  return [container.textContent ?? '', ...attributes]
    .join(' ')
    .replace(/minimumconnectiontime\.com|SkySonar|IATA|OAG|MCT|John F\.|\bF\./g, '')
    .replace(/[A-Z]{3}/g, '')
}

function calculate(
  view: ReturnType<typeof render>,
  labels: { airport: string; hours: string; minutes: string; button: string },
  input: { airport: string; hours: string; minutes: string }
) {
  fireEvent.change(view.getByLabelText(labels.airport), { target: { value: input.airport } })
  fireEvent.change(view.getByLabelText(labels.hours), { target: { value: input.hours } })
  fireEvent.change(view.getByLabelText(labels.minutes), { target: { value: input.minutes } })
  fireEvent.click(view.getByText(labels.button))
}

const KO = { airport: '환승 공항', hours: '시간', minutes: '분', button: '환승 시간 확인하기' }
const EN = {
  airport: 'Connecting airport',
  hours: 'Hours',
  minutes: 'Minutes',
  button: 'Check Connection Time',
}

describe('LayoverConnectionCalculatorTool — Korean UI', () => {
  beforeEach(() => {
    mockLocale = 'ko'
  })

  it('shows no fixed English in the form, the airport list or the no-match hint', () => {
    const view = render(<LayoverConnectionCalculatorTool />)
    fireEvent.focus(view.getByLabelText(KO.airport))
    expect(readableText(view.container)).not.toMatch(/[A-Za-z]{2,}/)

    fireEvent.change(view.getByLabelText(KO.airport), { target: { value: 'QQQ' } })
    expect(readableText(view.container)).not.toMatch(/[A-Za-z]{2,}/)
  })

  it.each([
    ['ICN', '3', '0', '여유 있음'],
    ['ICN', '2', '0', '빡빡함'],
    ['ICN', '1', '0', 'MCT 미달'],
    ['QQQ', '1', '0', 'MCT 미달'],
  ])('shows a fully Korean result for %s %s:%s', (airport, hours, minutes, verdict) => {
    const view = render(<LayoverConnectionCalculatorTool />)
    calculate(view, KO, { airport, hours, minutes })

    const region = view.getByRole('region', { name: '환승 시간 판정 결과' })
    expect(region.textContent).toContain(verdict)
    expect(region.textContent).toContain('90분')
    expect(region.textContent).toContain('보장하지 않습니다')
    expect(readableText(view.container)).not.toMatch(/[A-Za-z]{2,}/)
  })

  it('finds and selects an airport by its Korean name', () => {
    const view = render(<LayoverConnectionCalculatorTool />)
    const input = view.getByLabelText(KO.airport) as HTMLInputElement
    fireEvent.change(input, { target: { value: '나리타' } })
    fireEvent.mouseDown(view.getByText('도쿄 나리타 (NRT)'))
    expect(input.value).toBe('NRT — 도쿄 나리타 (NRT)')
  })

  it('does not keep the previously selected airport while a new name is being typed', () => {
    const view = render(<LayoverConnectionCalculatorTool />)
    const input = view.getByLabelText(KO.airport)
    fireEvent.change(input, { target: { value: 'ICN' } })
    expect(view.getByText(KO.button)).toBeEnabled()
    fireEvent.change(input, { target: { value: '하네다' } })
    expect(view.getByText(KO.button)).toBeDisabled()
  })
})

describe('LayoverConnectionCalculatorTool — English UI', () => {
  it('keeps the existing English result copy', () => {
    const view = render(<LayoverConnectionCalculatorTool />)
    calculate(view, EN, { airport: 'ICN', hours: '2', minutes: '0' })

    const text = view.getByRole('region', { name: 'Connection time evaluation result' }).textContent
    expect(text).toContain('Tight')
    expect(text).toContain('120 min available')
    expect(text).toContain('Recommended minimum connecting time:90 min')
    expect(text).toContain('does not guarantee you will make the connection.')
    expect(text).toContain('Source: minimumconnectiontime.com (citing IATA, July 2026)')
    expect(view.container.textContent).not.toMatch(/[가-힣]/)
  })
})
