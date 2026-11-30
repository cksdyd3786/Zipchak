// M3-5 마켓 패널: 골라야 할 가구·부족 가구·자투리 공간 → '들어가는 상품' → 놓아보기 → 구매
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { logEvent } from '../lib/api'
import type { FurnitureLayout, MarketFurnitureItem, Placement, RoomData } from '../types/schema'
import { fitsForSlot, maxPriceForSlot, slotsOf, splitByBudget, totalPrice } from './fit'

const CAT_LABEL: Record<string, string> = {
  bed: '침대', desk: '책상', chair: '의자', storage: '수납장', shelf: '선반', table: '테이블',
  wardrobe: '옷장', sofa: '소파', lamp: '조명', decor: '소품', etc: '기타',
}
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`

const S = {
  panel: { position: 'absolute', right: 12, top: 56, bottom: 80, width: 300, overflowY: 'auto', padding: 12, borderRadius: 8, background: '#16171bee', color: '#eee', fontFamily: 'sans-serif', fontSize: 13 },
  row: (on: boolean): CSSProperties => ({ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', marginTop: 6, borderRadius: 6, cursor: 'pointer', color: '#eee', border: `1px solid ${on ? '#ffd166' : '#3a3b42'}`, background: on ? '#ffd16622' : '#26272d' }),
  item: { padding: 10, marginTop: 8, borderRadius: 8, background: '#26272d', border: '1px solid #3a3b42' },
  badge: { display: 'inline-block', padding: '1px 6px', borderRadius: 10, background: '#2f6fed44', color: '#9fc3ff', fontSize: 11, marginLeft: 6 },
  btn: { padding: '5px 10px', marginRight: 6, marginTop: 6, borderRadius: 6, border: '1px solid #555', background: '#33343b', color: '#eee', cursor: 'pointer', fontSize: 12 },
  buy: { padding: '5px 10px', marginTop: 6, borderRadius: 6, border: 'none', background: '#2f6fed', color: '#fff', cursor: 'pointer', fontSize: 12 },
  h: { marginTop: 14, color: '#aaa', fontSize: 12 },
} as const

export interface MarketPanelProps {
  room: RoomData
  layout: FurnitureLayout
  catalog: MarketFurnitureItem[]
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** 슬롯(또는 선택 가구)을 상품으로 바꾼다 */
  onReplace: (instanceId: string, p: Placement) => void
  /** 자투리 공간 등 새 자리에 상품을 추가한다 */
  onAdd: (p: Placement) => void
  /** M3-6 예산 (원). null이면 제한 없음 */
  budget: number | null
  onBudgetChange: (b: number | null) => void
}

function buy(item: MarketFurnitureItem, room: RoomData, layout: FurnitureLayout) {
  logEvent({ type: 'purchase_click', roomId: room.roomId, layoutId: layout.layoutId, itemId: item.itemId })
  window.open(item.affiliateUrl || item.purchaseUrl, '_blank', 'noopener,noreferrer')
}

function ItemCard({ item, badge, dim, children }: { item: MarketFurnitureItem; badge?: string; dim?: boolean; children?: ReactNode }) {
  const d = item.dimensions
  return (
    <div style={{ ...S.item, opacity: dim ? 0.5 : 1 }}>
      <div style={{ fontWeight: 600 }}>{item.name}</div>
      <div style={{ color: '#aaa', marginTop: 2 }}>
        {item.brand} · {d.width}×{d.depth}×{d.height}mm
        {badge && <span style={S.badge}>{badge}</span>}
      </div>
      <div style={{ marginTop: 4, fontWeight: 700 }}>
        {won(item.price.amount)}
        {dim && <span style={{ ...S.badge, background: '#ff6b6b33', color: '#ff9b9b' }}>예산 초과</span>}
      </div>
      {children}
    </div>
  )
}

export function MarketPanel({ room, layout, catalog, selectedId, onSelect, onReplace, onAdd, budget, onBudgetChange }: MarketPanelProps) {
  const [showOver, setShowOver] = useState(false)
  const byId = useMemo(() => new Map(catalog.map((c) => [c.itemId, c])), [catalog])
  const slots = slotsOf(layout)
  const chosen = layout.placements.filter((p) => p.catalogItemId && byId.has(p.catalogItemId))
  const selected = layout.placements.find((p) => p.instanceId === selectedId && p.source !== 'existing' && !p.locked)
  const allFits = useMemo(() => (selected ? fitsForSlot(room, layout, selected, catalog) : []), [room, layout, selected, catalog])
  const total = totalPrice(layout, catalog)
  // M3-6: 이 자리에 쓸 수 있는 돈 = 예산 − 다른 자리 상품 합계
  const slotMax = selected ? maxPriceForSlot(layout, catalog, budget, selected.instanceId) : Infinity
  const { within: fits, over } = splitByBudget(allFits, slotMax)
  const overBudget = budget != null && total > budget
  const verifiedAt = catalog.reduce((m, c) => (c.verifiedAt > m ? c.verifiedAt : m), '')
  const missing = layout.analysis?.missingCategories ?? []
  const deadSpaces = (layout.analysis?.deadSpaces ?? []) as {
    id: string; polygon: { x: number; z: number }[]; maxBox: { width?: number; depth?: number }; suggestedCategories?: string[]
  }[]

  return (
    <div style={S.panel}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <b style={{ fontSize: 15 }}>🛒 마켓</b>
        <span>합계 <b style={{ color: overBudget ? '#ff6b6b' : undefined }}>{won(total)}</b></span>
      </div>
      {/* M3-6 예산 */}
      <div style={{ marginTop: 8 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          예산
          <input
            value={budget ?? ''}
            onChange={(e) => {
              const v = e.target.value.replace(/[^0-9]/g, '')
              onBudgetChange(v === '' ? null : Number(v))
            }}
            placeholder="제한 없음"
            inputMode="numeric"
            style={{ width: 110, padding: 4, background: '#26272d', color: '#eee', border: '1px solid #444', borderRadius: 4 }}
          />
          원
        </label>
        {budget != null && (
          <>
            <div style={{ marginTop: 6, height: 6, borderRadius: 3, background: '#33343b', overflow: 'hidden' }}>
              <div style={{ width: `${Math.min(100, (total / Math.max(budget, 1)) * 100)}%`, height: '100%', background: overBudget ? '#ff6b6b' : '#8fd19e' }} />
            </div>
            <div style={{ marginTop: 4, color: overBudget ? '#ff6b6b' : '#8fd19e' }}>
              {overBudget ? `예산을 ${won(total - budget)} 넘었어요` : `남은 예산 ${won(budget - total)}`}
            </div>
          </>
        )}
      </div>
      {verifiedAt && <div style={{ color: '#888', fontSize: 11, marginTop: 2 }}>가격은 {verifiedAt} 기준</div>}

      {slots.length > 0 && <div style={S.h}>골라야 할 가구 (누르면 3D에서 표시)</div>}
      {slots.map((s) => (
        <button key={s.instanceId} style={S.row(s.instanceId === selectedId)} onClick={() => onSelect(s.instanceId)}>
          {CAT_LABEL[s.category] ?? s.category} 자리 · {s.dimensions.width}×{s.dimensions.depth}
        </button>
      ))}

      {missing.length > 0 && (
        <>
          <div style={S.h}>부족한 가구 (공간이 모자라 못 넣음)</div>
          <div>{missing.map((c) => CAT_LABEL[c] ?? c).join(', ')}</div>
        </>
      )}

      {deadSpaces.length > 0 && <div style={S.h}>자투리 공간</div>}
      {deadSpaces.map((ds) => {
        const xs = ds.polygon.map((p) => p.x)
        const zs = ds.polygon.map((p) => p.z)
        const c = { x: Math.round((Math.min(...xs) + Math.max(...xs)) / 2), z: Math.round((Math.min(...zs) + Math.max(...zs)) / 2) }
        const cands = catalog.filter(
          (it) => (ds.suggestedCategories ?? []).includes(it.category) &&
            it.dimensions.width <= (ds.maxBox.width ?? 0) && it.dimensions.depth <= (ds.maxBox.depth ?? 0) &&
            (budget == null || it.price.amount <= budget - total),
        )
        return (
          <div key={ds.id} style={{ ...S.item, borderStyle: 'dashed' }}>
            <div>최대 {ds.maxBox.width}×{ds.maxBox.depth}mm</div>
            {cands.slice(0, 3).map((it) => (
              <ItemCard key={it.itemId} item={it} badge={`여유 ${(ds.maxBox.width ?? 0) - it.dimensions.width}mm`}>
                <button style={S.btn} onClick={() => onAdd({
                  instanceId: `inst_dead_${ds.id}_${it.itemId}`, source: 'catalog', catalogItemId: it.itemId, category: it.category,
                  dimensions: it.dimensions, position: c, rotationDeg: 0, locked: false,
                })}>놓아보기</button>
              </ItemCard>
            ))}
            {cands.length === 0 && <div style={{ color: '#888' }}>들어가는 상품이 없어요</div>}
          </div>
        )
      })}

      {selected && (
        <>
          <div style={S.h}>
            {CAT_LABEL[selected.category] ?? selected.category} 자리에 들어가는 상품 {fits.length}개
            {budget != null && Number.isFinite(slotMax) && <> · {won(Math.max(0, slotMax))} 이하</>}
          </div>
          {allFits.length === 0 && <div style={{ color: '#888', marginTop: 6 }}>이 자리에 들어가는 상품이 없어요. 가구를 옮겨 보세요</div>}
          {allFits.length > 0 && fits.length === 0 && <div style={{ color: '#888', marginTop: 6 }}>예산 안에 들어가는 상품이 없어요</div>}
          {[...fits.slice(0, 8), ...(showOver ? over : [])].map((f) => {
            const on = selected.catalogItemId === f.item.itemId
            return (
              <ItemCard key={f.item.itemId} item={f.item} badge={`여유 좌 ${f.margin.left} · 우 ${f.margin.right}mm`} dim={f.item.price.amount > slotMax}>
                {on ? (
                  <button style={S.buy} onClick={() => buy(f.item, room, layout)}>구매하러 가기 ↗</button>
                ) : (
                  <button
                    style={S.btn}
                    onClick={() => {
                      logEvent({ type: 'item_previewed', roomId: room.roomId, layoutId: layout.layoutId, itemId: f.item.itemId })
                      onReplace(selected.instanceId, f.placement)
                    }}
                  >
                    놓아보기
                  </button>
                )}
              </ItemCard>
            )
          })}
          {over.length > 0 && (
            <button style={S.btn} onClick={() => setShowOver((v) => !v)}>
              {showOver ? '예산 넘는 상품 숨기기' : `예산 넘는 상품 ${over.length}개 보기`}
            </button>
          )}
        </>
      )}

      {chosen.length > 0 && <div style={S.h}>고른 상품</div>}
      {chosen.map((p) => {
        const it = byId.get(p.catalogItemId!)!
        return (
          <ItemCard key={p.instanceId} item={it}>
            <button style={S.buy} onClick={() => buy(it, room, layout)}>구매하러 가기 ↗</button>
          </ItemCard>
        )
      })}

      {!slots.length && !chosen.length && !selected && (
        <div style={{ color: '#888', marginTop: 10 }}>가구를 누르면 그 자리에 들어가는 상품을 보여줘요</div>
      )}
    </div>
  )
}
