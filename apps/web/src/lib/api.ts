// REST 클라이언트. VITE_API_URL이 없으면 Mock으로 동작한다 (E의 API 서버가 붙기 전까지).
import { findViolations, type Violation } from '../layout/collision'
import { mockRecommend } from '../recommend/mockRecommend'
import { MOCK_QUESTIONS, type Answers, type Question } from '../recommend/questions'
import type { Weights } from '../recommend/weights'
import type { FurnitureLayout, MarketFurnitureItem, RoomData } from '../types/schema'

const API_URL = import.meta.env.VITE_API_URL as string | undefined

export interface ValidateResult {
  violations: Violation[]
  analysis: { score: number; scoreBreakdown?: Record<string, number>; reasons?: string[] } | null
}

/** POST /layouts/:layoutId/validate → { violations, analysis } (docs/api.md) */
export async function validateLayout(room: RoomData, layout: FurnitureLayout, signal?: AbortSignal): Promise<ValidateResult> {
  if (API_URL) {
    const res = await fetch(`${API_URL}/layouts/${layout.layoutId}/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(layout),
      signal,
    })
    if (!res.ok) throw new Error(`validate 실패: ${res.status}`)
    return res.json()
  }
  // Mock: 클라이언트 충돌 판정으로 위반을 만들고, 점수는 위반 수로 대충 깎는다 (실제 점수는 D의 엔진)
  await new Promise((r) => setTimeout(r, 150))
  const violations = findViolations(room, layout.placements)
  const ids = new Set(violations.map((v) => v.instanceId))
  return { violations, analysis: { score: Math.max(0, 90 - ids.size * 15), reasons: ['(Mock 점수: 엔진 연결 전)'] } }
}

/** GET /templates → RoomData[] (M1-3). API가 없으면 fixture 3종 */
export async function fetchTemplates(signal?: AbortSignal): Promise<RoomData[]> {
  if (API_URL) {
    const res = await fetch(`${API_URL}/templates`, { signal })
    if (!res.ok) throw new Error(`templates 실패: ${res.status}`)
    return res.json()
  }
  const [t4, t5, t6] = await Promise.all([
    import('@schema/fixtures/templates/tpl-4py-studio.json'),
    import('@schema/fixtures/templates/tpl-5py-studio.json'),
    import('@schema/fixtures/templates/tpl-6py-studio.json'),
  ])
  return [t4.default, t5.default, t6.default] as RoomData[]
}

/** GET /questions → 질문 3~5개 (M2-1). API가 없으면 엔진과 같은 Mock 질문 */
export async function fetchQuestions(signal?: AbortSignal): Promise<Question[]> {
  if (API_URL) {
    const res = await fetch(`${API_URL}/questions`, { signal })
    if (!res.ok) throw new Error(`questions 실패: ${res.status}`)
    return (await res.json()).questions
  }
  return MOCK_QUESTIONS
}

/** POST /rooms/:roomId/recommend → 배치안 최대 3개 (M2-1). API가 없으면 웹 Mock 추천 */
export async function recommendLayouts(
  room: RoomData,
  body: { answers: Answers; budget?: number | null; weights?: Weights },
  signal?: AbortSignal,
): Promise<FurnitureLayout[]> {
  if (API_URL) {
    const res = await fetch(`${API_URL}/rooms/${room.roomId}/recommend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
    // 서버에 없는 방(파일로 연 방 등)은 지금 API가 404를 준다 → Mock으로 대신 (저장 API 연결 전까지)
    if (res.status !== 404) {
      if (!res.ok) throw new Error(`recommend 실패: ${res.status}`)
      return res.json()
    }
  }
  await new Promise((r) => setTimeout(r, 300))
  return mockRecommend(room, body.answers, new Date(), body.weights)
}

/** GET /catalog → MarketFurnitureItem[] (M3-1). API가 없으면 fixtures/catalog.json */
export async function fetchCatalog(signal?: AbortSignal): Promise<MarketFurnitureItem[]> {
  if (API_URL) {
    const res = await fetch(`${API_URL}/catalog`, { signal })
    if (!res.ok) throw new Error(`catalog 실패: ${res.status}`)
    return res.json()
  }
  const mod = await import('@schema/fixtures/catalog.json')
  return (mod.default as unknown as MarketFurnitureItem[]).filter((c) => c.status === 'available')
}

export type EventType = 'item_previewed' | 'purchase_click' | 'recommend_viewed' | 'layout_saved'

/** POST /events (퍼널 기록). 실패해도 화면 동작은 막지 않는다 */
export function logEvent(event: { type: EventType; roomId?: string | null; layoutId?: string | null; itemId?: string | null }) {
  if (!API_URL) return
  void fetch(`${API_URL}/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
    keepalive: true, // 새 탭으로 넘어가도 요청이 끝나게
  }).catch(() => {})
}

/** 상품 3D 모델 주소. VITE_ASSET_BASE가 없으면 null → 반투명 박스로 대신 */
export function assetUrl(glbUrl: string | null | undefined): string | null {
  const base = import.meta.env.VITE_ASSET_BASE as string | undefined
  if (!glbUrl) return null
  if (/^https?:\/\//.test(glbUrl)) return glbUrl
  return base ? base.replace(/\/+$/, '') + glbUrl : null
}
