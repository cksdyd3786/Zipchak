// M2-5 점수 가중치 슬라이더 6개
import { WEIGHT_KEYS, WEIGHT_LABEL, WEIGHT_MAX, WEIGHT_MIN, type WeightKey, type Weights } from './weights'

const level = (v: number) => (v < 0.5 ? '거의 무시' : v < 0.9 ? '조금' : v <= 1.1 ? '보통' : v < 1.6 ? '중요' : '아주 중요')

export function WeightSliders({
  value,
  initial,
  onChange,
  onApply,
  loading,
}: {
  value: Weights
  /** 질문 답으로 정해진 값 ([처음 값으로] 버튼용) */
  initial: Weights
  onChange: (w: Weights) => void
  onApply: () => void
  loading?: boolean
}) {
  const changed = WEIGHT_KEYS.some((k) => value[k] !== initial[k])
  const set = (k: WeightKey, v: number) => onChange({ ...value, [k]: Math.round(v * 10) / 10 })
  return (
    <div style={{ padding: 14, borderRadius: 10, background: '#26272d', border: '1px solid #3a3b42', marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <b>무엇이 중요한가요?</b>
        <span style={{ color: '#888', fontSize: 12 }}>질문 답으로 정한 값에서 시작해요</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '8px 20px', marginTop: 10 }}>
        {WEIGHT_KEYS.map((k) => (
          <label key={k} style={{ fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{WEIGHT_LABEL[k].name}</span>
              <span style={{ color: value[k] !== initial[k] ? '#ffd166' : '#aaa' }}>{level(value[k])} ({value[k].toFixed(1)})</span>
            </div>
            <input
              type="range"
              min={WEIGHT_MIN}
              max={WEIGHT_MAX}
              step={0.1}
              value={value[k]}
              onChange={(e) => set(k, Number(e.target.value))}
              style={{ width: '100%' }}
              aria-label={WEIGHT_LABEL[k].name}
            />
            <div style={{ color: '#777', fontSize: 11 }}>{WEIGHT_LABEL[k].hint}</div>
          </label>
        ))}
      </div>
      <div style={{ marginTop: 10 }}>
        <button
          onClick={onApply}
          disabled={loading}
          style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#2f6fed', color: '#fff', cursor: 'pointer', marginRight: 8, opacity: loading ? 0.6 : 1 }}
        >
          {loading ? '다시 추천 중…' : '이 중요도로 다시 추천'}
        </button>
        {changed && (
          <button
            onClick={() => onChange(initial)}
            style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #555', background: '#33343b', color: '#eee', cursor: 'pointer' }}
          >
            처음 값으로
          </button>
        )}
      </div>
    </div>
  )
}
