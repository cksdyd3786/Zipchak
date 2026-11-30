// M2-5 점수 가중치. 엔진 services/engine/app/weights.json 과 같은 값 (D가 튜닝하면 같이 맞춘다).
// 질문 답 → 초기 가중치 → 사용자가 슬라이더로 조절 → POST /rooms/:roomId/recommend 의 weights
import type { Answers } from './questions'

export const WEIGHT_KEYS = ['circulation', 'daylight', 'monitorGlare', 'openness', 'storageAccess', 'bedPlacement'] as const
export type WeightKey = (typeof WEIGHT_KEYS)[number]
export type Weights = Record<WeightKey, number>

export const WEIGHT_LABEL: Record<WeightKey, { name: string; hint: string }> = {
  circulation: { name: '동선', hint: '걸어 다닐 길이 넓게' },
  daylight: { name: '채광', hint: '책상·생활공간에 햇빛' },
  monitorGlare: { name: '모니터 눈부심 방지', hint: '창이 모니터 뒤로 비치지 않게' },
  openness: { name: '개방감', hint: '가운데를 넓게 비우기' },
  storageAccess: { name: '수납 접근성', hint: '수납장을 꺼내기 쉬운 곳에' },
  bedPlacement: { name: '침대 위치', hint: '문·창에서 먼 아늑한 자리' },
}

/** 슬라이더 범위 */
export const WEIGHT_MIN = 0
export const WEIGHT_MAX = 2

const BASE: Weights = { monitorGlare: 1, daylight: 1, circulation: 1, openness: 1, storageAccess: 1, bedPlacement: 1 }

const DELTA: Record<string, Record<string, Partial<Weights>>> = {
  deskHours: { lt1: { monitorGlare: -0.5, daylight: -0.3 }, '1to4': {}, gt4: { monitorGlare: 0.8, daylight: 0.5 } },
  guests: { rare: { openness: -0.4 }, monthly: {}, weekly: { openness: 0.8, circulation: 0.3 } },
  sleepSensitivity: { no: { bedPlacement: -0.4 }, some: {}, yes: { bedPlacement: 0.9 } },
  stuff: { few: { storageAccess: -0.3 }, normal: {}, many: { storageAccess: 0.8 } },
  monitors: { '0': { monitorGlare: -0.2 }, '1': {}, '2plus': { monitorGlare: 0.5 } },
}

/** 엔진 preferences.weights_from_answers 와 같은 계산 (0 아래로는 안 내려감) */
export function weightsFromAnswers(answers: Answers): Weights {
  const w = { ...BASE }
  for (const [q, opt] of Object.entries(answers)) {
    for (const [k, d] of Object.entries(DELTA[q]?.[opt] ?? {})) {
      const key = k as WeightKey
      w[key] = Math.max(0, Math.round((w[key] + (d ?? 0)) * 10) / 10)
    }
  }
  return w
}
