# Tech Debt Tracker

## 활성 부채

| ID | 영역 | 내용 | 심각도 | 발견일 |
|----|------|------|--------|--------|
| TD-001 | 광고 (`components/ui/AdSlot.tsx`) | AdSense 승인 전까지 모든 페이지에서 AdSlot 배치를 제거함(2026-10-23). 광고를 다시 넣을 때 해결할 것: (1) `<ins>`에 `data-ad-slot`이 없고 `adsbygoogle.push({})` 호출도 없어 수동 광고 단위가 채워지지 않음 (2) 슬롯마다 `adsense-script-${position}`로 스크립트를 중복 삽입함 (3) 페이지가 `tools-config.ts`의 `adSlots`를 읽지 않고 위치를 하드코딩했었음 → config 기반 렌더링으로 바꿀 것 (4) `mid-content`와 `above-faq`가 사이 콘텐츠 없이 붙어 있었음 | 중 | 2026-10-23 |
| TD-002 | 국제화 (`components/tools/*/*Tool.tsx`) | KO 페이지에서도 계산기 입력·결과 화면이 영어로 고정된 툴 9개: bac-calculator, flight-delay-compensation, growth-percentile, height-predictor, hydrometer-temperature-correction, jetlag-recovery-calculator, password-generator, sleep-schedule, visa-requirement-checker. 컴포넌트에 locale 처리가 없음. 면책 문구도 함께 번역해야 하므로 YMYL 툴(bac·growth·sleep·flight-delay·visa)은 문구 검수가 필요함. layover-connection-calculator는 2026-12-30에 해결했으며, 같은 방식(`useLocale` + 컴포넌트 안 `COPY`)을 따르면 됨 | 중 | 2026-12-30 |

## 해결된 부채

| ID | 내용 | 해결일 | PR |
|----|------|--------|----|

---

## 심각도 기준

| 심각도 | 기준 |
|--------|------|
| 높음 | 버그 유발 가능, 보안 문제, 타입 안전성 훼손 |
| 중 | 코드 냄새, 중복, 레이어 규칙 임시 우회 |
| 낮음 | 리팩터링 필요하지만 동작에 영향 없음 |

## 관리 원칙

1. 부채 발생 즉시 기록한다. 나중에 기억에 의존하지 않는다.
2. 해결되면 "해결된 부채" 섹션으로 이동한다. 삭제하지 않는다.
3. "높음" 부채가 3개 이상이면 다음 phase 시작 전에 해소한다.

> 작성 가이드: [tech-debt-tracker-guide.md](tech-debt-tracker-guide.md)
