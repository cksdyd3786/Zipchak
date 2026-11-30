// M1-4 꼭짓점 편집 화면: 왼쪽 평면도(드래그·추가·삭제) + 문·창문 입력, 오른쪽 3D 미리보기
import { useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { RoomScene } from '../scene/RoomScene'
import type { Facing, Point2, RoomData } from '../types/schema'
import {
  MAX_OPENINGS_POLY, MAX_VERTICES, MIN_VERTICES, addVertex, buildRoomFromPoly, moveVertex, removeVertex, roomToPolyForm,
  validatePoly, wallLength, type PolyForm, type PolyOpening,
} from './polygon'

const FACINGS: Exclude<Facing, null>[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const S = {
  panel: { width: 360, padding: 14, overflowY: 'auto', background: '#16171b', color: '#eee', fontFamily: 'sans-serif', fontSize: 13, boxSizing: 'border-box' } as const,
  row: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, margin: '5px 0' } as const,
  input: { width: 100, padding: 4, background: '#26272d', color: '#eee', border: '1px solid #444', borderRadius: 4 } as const,
  btn: { padding: '5px 10px', marginRight: 6, background: '#33343b', color: '#eee', border: '1px solid #555', borderRadius: 6, cursor: 'pointer', fontSize: 12 } as const,
  card: { border: '1px solid #3a3b42', borderRadius: 8, padding: 8, margin: '8px 0' } as const,
  error: { color: '#ff6b6b', fontSize: 12, margin: '3px 0' } as const,
}

const newPolyOpening = (type: 'door' | 'window', key: string): PolyOpening =>
  type === 'door'
    ? { key, type, wallIndex: 0, offset: 300, width: 900, height: 2100, sillHeight: 0, facing: null, hingeSide: 'left', opensInward: true }
    : { key, type, wallIndex: 0, offset: 500, width: 1200, height: 1200, sillHeight: 900, facing: null, hingeSide: 'left', opensInward: false }

const DEFAULT_L: PolyForm = {
  name: '내 방',
  ceilingHeight: 2400,
  points: [{ x: 0, z: 0 }, { x: 3200, z: 0 }, { x: 3200, z: 1600 }, { x: 4600, z: 1600 }, { x: 4600, z: 4800 }, { x: 0, z: 4800 }],
  openings: [],
}

function Num(props: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label style={S.row}>
      <span>{props.label}</span>
      <input type="number" step={10} value={Number.isNaN(props.value) ? '' : props.value}
        onChange={(e) => props.onChange(e.target.value === '' ? NaN : Number(e.target.value))} style={S.input} />
    </label>
  )
}

/** 평면도 SVG: 꼭짓점 드래그, 변 가운데 [+]로 추가, 꼭짓점 선택 후 삭제 */
function PlanCanvas({ form, setForm, selected, setSelected, badWalls }: {
  form: PolyForm
  setForm: (f: PolyForm) => void
  selected: number | null
  setSelected: (i: number | null) => void
  badWalls: Set<number>
}) {
  const svg = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<number | null>(null)
  // 드래그 중에는 화면 범위를 고정해서 덜덜 떨지 않게
  const [frozen, setFrozen] = useState<string | null>(null)
  const pts = form.points
  const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z)
  const pad = 1200
  const live = `${Math.min(...xs) - pad} ${Math.min(...zs) - pad} ${Math.max(...xs) - Math.min(...xs) + pad * 2} ${Math.max(...zs) - Math.min(...zs) + pad * 2}`
  const viewBox = frozen ?? live
  const r = Math.max(...xs) - Math.min(...xs) > 6000 ? 160 : 120

  const toMm = (e: RPointerEvent): Point2 => {
    const el = svg.current!
    const pt = el.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    const m = pt.matrixTransform(el.getScreenCTM()!.inverse())
    return { x: m.x, z: m.y }
  }

  return (
    <svg
      ref={svg}
      viewBox={viewBox}
      style={{ width: '100%', height: 300, background: '#1e1f24', borderRadius: 8, touchAction: 'none' }}
      onPointerMove={(e) => drag !== null && setForm(moveVertex(form, drag, toMm(e)))}
      onPointerUp={() => {
        setDrag(null)
        setFrozen(null)
      }}
    >
      <polygon points={pts.map((p) => `${p.x},${p.z}`).join(' ')} fill="#d9c7a7" fillOpacity={0.5} stroke="none" />
      {pts.map((p, i) => {
        const q = pts[(i + 1) % pts.length]
        const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }
        return (
          <g key={`e${i}`}>
            <line x1={p.x} y1={p.z} x2={q.x} y2={q.z} stroke={badWalls.has(i) ? '#ff5a5a' : '#eee'} strokeWidth={60} />
            <text x={mid.x} y={mid.z - 120} fill="#9fc3ff" fontSize={220} textAnchor="middle">{i + 1}</text>
            {pts.length < MAX_VERTICES && (
              <g style={{ cursor: 'pointer' }} onPointerDown={(e) => { e.stopPropagation(); setForm(addVertex(form, i)) }}>
                <circle cx={mid.x} cy={mid.z} r={r * 0.8} fill="#2f6fed" />
                <text x={mid.x} y={mid.z + 70} fill="#fff" fontSize={200} textAnchor="middle">+</text>
              </g>
            )}
          </g>
        )
      })}
      {pts.map((p, i) => (
        <circle
          key={`v${i}`}
          cx={p.x}
          cy={p.z}
          r={r}
          fill={selected === i ? '#ffd166' : '#fff'}
          stroke="#2f6fed"
          strokeWidth={40}
          style={{ cursor: 'grab' }}
          onPointerDown={(e) => {
            e.stopPropagation()
            ;(e.target as Element).setPointerCapture(e.pointerId)
            setSelected(i)
            setDrag(i)
            setFrozen(live)
          }}
        />
      ))}
    </svg>
  )
}

export interface PolygonEditorProps {
  /** 템플릿·저장한 방에서 시작 (없으면 ㄱ자 기본 모양) */
  initialRoom?: RoomData
  onSave?: (room: RoomData) => void
  onUseRoom?: (room: RoomData) => void
}

export function PolygonEditor({ initialRoom, onSave, onUseRoom }: PolygonEditorProps) {
  const [form, setForm] = useState<PolyForm>(() => (initialRoom && roomToPolyForm(initialRoom)) || DEFAULT_L)
  const [selected, setSelected] = useState<number | null>(null)
  const [nextKey, setNextKey] = useState(1)

  const errors = useMemo(() => validatePoly(form), [form])
  const badWalls = new Set(errors.filter((e) => e.target.startsWith('wall:')).map((e) => Number(e.target.slice(5))))
  const shapeOk = !errors.some((e) => e.target === 'points' || e.target.startsWith('wall:') || e.target === 'ceilingHeight')

  // 미리보기: 모양이 정상일 때만 갱신
  const [preview, setPreview] = useState<RoomData>(() => buildRoomFromPoly(form, { base: initialRoom }))
  const [prevForm, setPrevForm] = useState(form)
  if (prevForm !== form) {
    setPrevForm(form)
    if (shapeOk) setPreview(buildRoomFromPoly(form, { base: initialRoom, roomId: preview.roomId }))
  }

  const room = () => buildRoomFromPoly(form, { base: initialRoom, roomId: preview.roomId })
  const updateOpening = (key: string, patch: Partial<PolyOpening>) =>
    setForm({ ...form, openings: form.openings.map((o) => (o.key === key ? { ...o, ...patch } : o)) })
  const save = () => {
    const r = room()
    if (onSave) return onSave(r)
    const blob = new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${r.roomId}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div style={{ display: 'flex', width: '100%', height: '100%' }}>
      <div style={S.panel}>
        <h3 style={{ margin: '0 0 6px' }}>꼭짓점으로 방 만들기</h3>
        {initialRoom?.source === 'template' && <div style={{ color: '#9fc3ff', fontSize: 12 }}>템플릿에서 시작: {initialRoom.name}</div>}
        <div style={{ color: '#888', fontSize: 12, margin: '4px 0 8px' }}>
          꼭짓점을 끌어서 옮기고, 파란 [+]로 추가해요 ({form.points.length}/{MAX_VERTICES}). 50mm 단위
        </div>
        <PlanCanvas form={form} setForm={setForm} selected={selected} setSelected={setSelected} badWalls={badWalls} />
        <div style={{ marginTop: 6 }}>
          {selected !== null && selected < form.points.length ? (
            <>
              <span style={{ marginRight: 8 }}>꼭짓점 {selected + 1}: ({form.points[selected].x}, {form.points[selected].z})</span>
              <button
                style={S.btn}
                disabled={form.points.length <= MIN_VERTICES}
                onClick={() => {
                  setForm(removeVertex(form, selected))
                  setSelected(null)
                }}
              >
                꼭짓점 삭제
              </button>
            </>
          ) : (
            <span style={{ color: '#888' }}>꼭짓점을 누르면 삭제할 수 있어요</span>
          )}
        </div>

        <label style={S.row}><span>방 이름</span>
          <input value={form.name} maxLength={40} onChange={(e) => setForm({ ...form, name: e.target.value })} style={S.input} />
        </label>
        <Num label="천장 높이 (mm)" value={form.ceilingHeight} onChange={(v) => setForm({ ...form, ceilingHeight: v })} />
        {errors.filter((e) => e.target === 'points' || e.target.startsWith('wall:') || e.target === 'ceilingHeight')
          .map((e, i) => <div key={i} style={S.error}>{e.message}</div>)}

        <h4 style={{ margin: '12px 0 4px' }}>문·창문 ({form.openings.length}/{MAX_OPENINGS_POLY})</h4>
        {form.openings.map((o) => {
          const errs = errors.filter((e) => e.target === o.key)
          return (
            <div key={o.key} style={{ ...S.card, ...(errs.length ? { borderColor: '#ff5a5a' } : {}) }}>
              <div style={S.row}>
                <b>{o.type === 'door' ? '🚪 문' : '🪟 창문'}</b>
                <button style={S.btn} onClick={() => setForm({ ...form, openings: form.openings.filter((x) => x.key !== o.key) })}>삭제</button>
              </div>
              <label style={S.row}><span>벽 번호</span>
                <select value={o.wallIndex} onChange={(e) => updateOpening(o.key, { wallIndex: Number(e.target.value) })} style={S.input}>
                  {form.points.map((_, i) => <option key={i} value={i}>벽 {i + 1} ({Math.round(wallLength(form.points, i))}mm)</option>)}
                </select>
              </label>
              <div style={{ color: '#888', fontSize: 11 }}>거리는 벽 번호 앞쪽 꼭짓점(벽 {o.wallIndex + 1}의 시작)부터</div>
              <Num label="거리 (mm)" value={o.offset} onChange={(v) => updateOpening(o.key, { offset: v })} />
              <Num label="폭 (mm)" value={o.width} onChange={(v) => updateOpening(o.key, { width: v })} />
              <Num label="높이 (mm)" value={o.height} onChange={(v) => updateOpening(o.key, { height: v })} />
              {o.type === 'window' ? (
                <>
                  <Num label="하단 높이 (mm)" value={o.sillHeight} onChange={(v) => updateOpening(o.key, { sillHeight: v })} />
                  <label style={S.row}><span>방위</span>
                    <select value={o.facing ?? ''} onChange={(e) => updateOpening(o.key, { facing: (e.target.value || null) as Facing })} style={S.input}>
                      <option value="">모름</option>
                      {FACINGS.map((f) => <option key={f} value={f}>{f}</option>)}
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <label style={S.row}><span>경첩</span>
                    <select value={o.hingeSide} onChange={(e) => updateOpening(o.key, { hingeSide: e.target.value as 'left' | 'right' })} style={S.input}>
                      <option value="left">왼쪽</option><option value="right">오른쪽</option>
                    </select>
                  </label>
                  <label style={S.row}><span>열림</span>
                    <select value={o.opensInward ? 'in' : 'out'} onChange={(e) => updateOpening(o.key, { opensInward: e.target.value === 'in' })} style={S.input}>
                      <option value="in">방 안쪽</option><option value="out">방 바깥쪽</option>
                    </select>
                  </label>
                </>
              )}
              {errs.map((e, i) => <div key={i} style={S.error}>{e.message}</div>)}
            </div>
          )
        })}
        {(['door', 'window'] as const).map((t) => (
          <button key={t} style={S.btn} disabled={form.openings.length >= MAX_OPENINGS_POLY} onClick={() => {
            setForm({ ...form, openings: [...form.openings, newPolyOpening(t, `n${nextKey}`)] })
            setNextKey((k) => k + 1)
          }}>+ {t === 'door' ? '문' : '창문'}</button>
        ))}
        {errors.filter((e) => e.target === 'openings').map((e, i) => <div key={i} style={S.error}>{e.message}</div>)}

        <hr style={{ borderColor: '#333', margin: '14px 0' }} />
        <button
          style={{ ...S.btn, width: '100%', padding: 10, fontSize: 14, background: errors.length ? '#3a2a2a' : '#2f6fed', cursor: errors.length ? 'not-allowed' : 'pointer' }}
          disabled={errors.length > 0}
          onClick={save}
        >
          {errors.length ? `저장 불가 (오류 ${errors.length}개)` : '저장'}
        </button>
        {onUseRoom && (
          <button style={{ ...S.btn, width: '100%', padding: 10, marginTop: 8, fontSize: 14 }} disabled={errors.length > 0} onClick={() => onUseRoom(room())}>
            🪑 이 방에서 가구 배치 →
          </button>
        )}
      </div>
      <div style={{ flex: 1, position: 'relative' }}>
        <RoomScene key={preview.roomId} room={preview} />
      </div>
    </div>
  )
}
