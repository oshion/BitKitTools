import type { ActionLog, ActionLogEntry } from './detectStagnation'

/**
 * History block for spec prompts. data/history.md holds older AI summaries, so specs may use
 * it to avoid repeating work but not as evidence about the current state of a page. An
 * unverified "button defect" spread into three specs this way (2026-11-16 report).
 */
export function buildSpecHistorySection(historyMd: string): string {
  if (!historyMd.trim()) return '## 과거 이력\n\n(아직 이력 없음)'
  return `## 과거 이력 (이미 시도한 일과 결정을 확인하는 용도)

아래 기록은 현황의 근거가 아닙니다. 현황은 이 프롬프트의 근거 수치만 사용하세요.
페이지 코드와 화면 요소는 제공되지 않았으므로 버튼·링크 결함을 추정하지 마세요.

${historyMd}`
}

const RESULT_LABELS: Record<NonNullable<ActionLogEntry['status']>, string> = {
  'in-progress': '효과 측정 중',
  kept: '효과 있음(유지)',
  'rolled-back': '되돌림',
  'no-improvement': '효과 없음',
}

/**
 * Changes already deployed to this page, from data/action-log.json. history.md does not record
 * every deployment: the 2026-12-14 growth spec proposed an EN title rewrite shipped on 11-19.
 */
export function buildDeployedChangesSection(actionLog: ActionLog, page: string): string {
  const entries = actionLog.actions.filter((action) => action.page === page)
  if (entries.length === 0) return ''
  const lines = entries.map((entry) => {
    const result = entry.status ? RESULT_LABELS[entry.status] : '결과 미기록'
    return `- ${entry.deployedAt.slice(0, 10)} (${result}): ${entry.description}`
  })
  return `## 이 페이지에 이미 배포한 변경

아래 변경은 이미 적용돼 있습니다. 같은 변경을 다시 제안하지 말고, "효과 없음"인 방식은 표현만 바꿔 반복하지 마세요.

${lines.join('\n')}`
}
