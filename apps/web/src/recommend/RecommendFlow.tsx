// M2-1 취향 질문 → 배치안 카드 3개 → 선택하면 M4-2 편집기에서 미세 조정·저장
import { useEffect, useState } from 'react'
import { fetchQuestions, recommendLayouts } from '../lib/api'
import { LayoutEditor } from '../layout/LayoutEditor'
import type { FurnitureLayout, RoomData } from '../types/schema'
import type { Answers, Question } from './questions'
import { WeightSliders } from './WeightSliders'
import { weightsFromAnswers, type Weights } from './weights'

const C = {
  page: { padding: 24, height: '100%', boxSizing: 'border-box', overflowY: 'auto', background: '#1e1f24', color: '#eee', fontFamily: 'sans-serif' },
  card: { padding: 14, borderRadius: 10, background: '#26272d', border: '1px solid #3a3b42', color: '#eee', textAlign: 'left', cursor: 'pointer' },
  opt: (on: boolean) => ({
    padding: '10px 14px', borderRadius: 8, border: `2px solid ${on ? '#2f6fed' : '#3a3b42'}`,
    background: on ? '#2f6fed33' : '#26272d', color: '#eee', cursor: 'pointer', fontSize: 14,
  }),
  primary: { padding: '10px 18px', borderRadius: 8, border: 'none', background: '#2f6fed', color: '#fff', fontSize: 15, cursor: 'pointer' },
} as const

const CAT_COLOR: Record<string, string> = {
  bed: '#7fa7d9', desk: '#c79a6b', chair: '#e0b15c', storage: '#9c8cc9', table: '#d08c60', wardrobe: '#8d7b68', sofa: '#d77a8f',
}

/** 카드용 평면도 썸네일: 바닥 + 가구 박스 */
function LayoutThumb({ room, layout }: { room: RoomData; layout: FurnitureLayout }) {
  const xs = room.floorPolygon.map((p) => p.x)
  const zs = room.floorPolygon.map((p) => p.z)
  const w = Math.max(...xs), d = Math.max(...zs), pad = 150
  return (
    <svg viewBox={`${-pad} ${-pad} ${w + pad * 2} ${d + pad * 2}`} style={{ width: '100%', height: 170 }}>
      <polygon points={room.floorPolygon.map((p) => `${p.x},${p.z}`).join(' ')} fill="#4a4237" stroke="#ddd" strokeWidth={60} />
      {layout.placements.map((p) => {
        const odd = p.rotationDeg % 180 !== 0
        const pw = odd ? p.dimensions.depth : p.dimensions.width
        const pd = odd ? p.dimensions.width : p.dimensions.depth
        return <rect key={p.instanceId} x={p.position.x - pw / 2} y={p.position.z - pd / 2} width={pw} height={pd} fill={CAT_COLOR[p.category] ?? '#aaa'} />
      })}
    </svg>
  )
}

/** 사야 할(새로 들어오는) 가구 수 */
const newItems = (l: FurnitureLayout) => l.placements.filter((p) => p.source !== 'existing').length

export function RecommendFlow({ room }: { room: RoomData }) {
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [answers, setAnswers] = useState<Answers>({})
  const [budget, setBudget] = useState('')
  const [layouts, setLayouts] = useState<FurnitureLayout[] | null>(null)
  const [picked, setPicked] = useState<FurnitureLayout | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  // M2-5: 슬라이더 가중치 (질문 답에서 시작)
  const [weights, setWeights] = useState<Weights | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    fetchQuestions(ctrl.signal).then(setQuestions).catch((e: Error) => e.name !== 'AbortError' && setError(e.message))
    return () => ctrl.abort()
  }, [])

  const allAnswered = !!questions && questions.every((q) => answers[q.id])
  // M3-6: 질문 화면에서 넣은 예산을 마켓까지 이어 준다
  const budgetDigits = budget.replace(/[^0-9]/g, '')
  const budgetWon = budgetDigits === '' ? null : Number(budgetDigits)
  const request = async (w: Weights) => {
    setLoading(true)
    setError('')
    try {
      setLayouts(await recommendLayouts(room, { answers, budget: budgetWon, weights: w }))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }
  // 질문 화면 → 답으로 초기 가중치를 정하고 추천
  const submit = () => {
    const w = weightsFromAnswers(answers)
    setWeights(w)
    void request(w)
  }

  // 3단계: 고른 배치안을 M4-2 편집기로
  if (picked) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ padding: 8, background: '#16171b' }}>
          <button style={{ ...C.card, padding: '6px 12px' }} onClick={() => setPicked(null)}>← 배치안 다시 고르기</button>
          <span style={{ color: '#aaa', marginLeft: 12, fontFamily: 'sans-serif', fontSize: 13 }}>{picked.title} · 끌어서 미세 조정 후 저장</span>
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>
          <LayoutEditor key={picked.layoutId} room={room} initialLayout={picked} budget={budgetWon} />
        </div>
      </div>
    )
  }

  // 2단계: 카드 3개
  if (layouts) {
    return (
      <div style={C.page}>
        <button style={{ ...C.card, padding: '6px 12px' }} onClick={() => setLayouts(null)}>← 질문 다시 답하기</button>
        <h3>{room.name}에 맞는 배치안</h3>
        {weights && (
          <WeightSliders
            value={weights}
            initial={weightsFromAnswers(answers)}
            onChange={setWeights}
            onApply={() => void request(weights)}
            loading={loading}
          />
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 16 }}>
          {layouts.map((l) => (
            <button key={l.layoutId} style={C.card} onClick={() => setPicked(l)}>
              <LayoutThumb room={room} layout={l} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 8 }}>
                <b style={{ fontSize: 16 }}>{l.title}</b>
                <span style={{ fontSize: 20, fontWeight: 700, color: '#8fd19e' }}>{l.analysis?.score ?? '–'}점</span>
              </div>
              <div style={{ color: '#ccc', fontSize: 13, marginTop: 6 }}>{l.analysis?.reasons?.[0]}</div>
              <div style={{ color: '#9fc3ff', fontSize: 13, marginTop: 6 }}>추가 필요 가구 {newItems(l)}개</div>
            </button>
          ))}
        </div>
      </div>
    )
  }

  // 1단계: 질문
  return (
    <div style={C.page}>
      <h3 style={{ marginTop: 0 }}>몇 가지만 알려 주세요</h3>
      <div style={{ color: '#aaa', fontSize: 13, marginBottom: 16 }}>{room.name} · 답에 맞춰 배치안 3개를 만들어요</div>
      {!questions && !error && <div style={{ color: '#aaa' }}>질문 불러오는 중…</div>}
      {questions?.map((q, i) => (
        <div key={q.id} style={{ marginBottom: 18 }}>
          <div style={{ marginBottom: 8 }}>{i + 1}. {q.text}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {q.options.map((o) => (
              <button key={o.id} style={C.opt(answers[q.id] === o.id)} onClick={() => setAnswers((a) => ({ ...a, [q.id]: o.id }))}>
                {o.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      {questions && (
        <div style={{ marginBottom: 18 }}>
          <div style={{ marginBottom: 8 }}>가구 예산 (선택)</div>
          <input
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            placeholder="예: 500000"
            inputMode="numeric"
            style={{ padding: 8, width: 180, background: '#26272d', color: '#eee', border: '1px solid #444', borderRadius: 6 }}
          /> 원
        </div>
      )}
      {error && <div style={{ color: '#ff6b6b', marginBottom: 12 }}>{error}</div>}
      <button style={{ ...C.primary, opacity: allAnswered && !loading ? 1 : 0.5 }} disabled={!allAnswered || loading} onClick={submit}>
        {loading ? '배치안 만드는 중…' : allAnswered ? '배치안 3개 받기' : '모든 질문에 답해 주세요'}
      </button>
    </div>
  )
}
