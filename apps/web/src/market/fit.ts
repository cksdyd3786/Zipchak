// M3-5 '들어가는 상품' 판정 (순수 함수, mm).
// 슬롯 = 아직 실제 상품이 정해지지 않은 자리(catalogItemId 없는 배치 가구).
// 상품을 슬롯 자리에 넣어 보고(뒷면은 같은 벽에 붙인 채) 충돌이 없으면 '들어감'.
import { findViolations, footprint, intersects, rectInsidePolygon, fixtureRects, type Rect } from '../layout/collision'
import type { FurnitureLayout, MarketFurnitureItem, Placement, RoomData } from '../types/schema'

/** 실제 상품을 골라야 하는 자리 */
export const slotsOf = (layout: FurnitureLayout) =>
  layout.placements.filter((p) => !p.catalogItemId && p.source !== 'existing' && !p.locked)

/** 회전별 정면 방향 (회전 0 = +Z, 반시계 90° = +X) */
function frontDir(rot: number) {
  return [{ x: 0, z: 1 }, { x: 1, z: 0 }, { x: 0, z: -1 }, { x: -1, z: 0 }][(rot / 90) % 4]
}

/** 슬롯 자리에 상품을 넣은 배치. 뒷면(벽 쪽) 위치는 그대로, 폭 방향 중심도 그대로 */
export function placeInSlot(slot: Placement, item: MarketFurnitureItem): Placement {
  const f = frontDir(slot.rotationDeg)
  const shift = (item.dimensions.depth - slot.dimensions.depth) / 2
  return {
    ...slot,
    source: 'catalog',
    catalogItemId: item.itemId,
    category: item.category,
    dimensions: item.dimensions,
    position: { x: Math.round(slot.position.x + f.x * shift), z: Math.round(slot.position.z + f.z * shift) },
  }
}

const rectOf = (p: Placement) => footprint(p.position.x, p.position.z, p.dimensions.width, p.dimensions.depth, p.rotationDeg)

/** 놓인 가구 기준 좌·우 여유 (mm, 최대 cap). 가구 정면에 서서 볼 때 왼쪽·오른쪽 (CLAUDE.md clearance 규약) */
export function sideMargins(room: RoomData, others: Placement[], p: Placement, cap = 500) {
  const r = rectOf(p)
  const blockers: Rect[] = [...others.map(rectOf), ...fixtureRects(room).map((f) => f.rect)]
  const free = (test: Rect) => rectInsidePolygon(test, room.floorPolygon) && !blockers.some((b) => intersects(test, b))
  // 가구 정면에 서서 가구를 보면 바라보는 방향 d = −f, 그 사람의 왼쪽 = (d.z, −d.x) = (−f.z, f.x)
  // 회전 0(정면 +Z) → 왼쪽 = −X (CLAUDE.md clearance 규약과 같음)
  const f = frontDir(p.rotationDeg)
  const left = { x: -f.z, z: f.x }
  const grow = (dir: { x: number; z: number }) => {
    let m = 0
    for (let step = 10; step <= cap; step += 10) {
      const t: Rect = {
        minX: dir.x < 0 ? r.minX - step : dir.x > 0 ? r.maxX : r.minX,
        maxX: dir.x < 0 ? r.minX : dir.x > 0 ? r.maxX + step : r.maxX,
        minZ: dir.z < 0 ? r.minZ - step : dir.z > 0 ? r.maxZ : r.minZ,
        maxZ: dir.z < 0 ? r.minZ : dir.z > 0 ? r.maxZ + step : r.maxZ,
      }
      if (!free(t)) break
      m = step
    }
    return m
  }
  return { left: grow(left), right: grow({ x: -left.x, z: -left.z }) }
}

export interface FitResult {
  item: MarketFurnitureItem
  placement: Placement
  margin: { left: number; right: number }
}

/** 슬롯에 들어가는 상품 목록 (같은 카테고리, 충돌 없음). 여유가 큰 순 → 싼 순 */
export function fitsForSlot(room: RoomData, layout: FurnitureLayout, slot: Placement, catalog: MarketFurnitureItem[]): FitResult[] {
  const others = layout.placements.filter((p) => p.instanceId !== slot.instanceId)
  return catalog
    .filter((it) => it.category === slot.category && it.status === 'available')
    .flatMap((item) => {
      const placement = placeInSlot(slot, item)
      if (findViolations(room, [...others, placement]).some((v) => v.instanceId === slot.instanceId)) return []
      return [{ item, placement, margin: sideMargins(room, others, placement) }]
    })
    .sort((a, b) => Math.min(b.margin.left, b.margin.right) - Math.min(a.margin.left, a.margin.right) || a.item.price.amount - b.item.price.amount)
}

/** 배치안에 들어간 실제 상품 합계 (원) */
export function totalPrice(layout: FurnitureLayout, catalog: MarketFurnitureItem[]) {
  const byId = new Map(catalog.map((c) => [c.itemId, c]))
  return layout.placements.reduce((sum, p) => sum + (p.catalogItemId ? byId.get(p.catalogItemId)?.price.amount ?? 0 : 0), 0)
}
