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

export type Anchor = -1 | 0 | 1

/**
 * 슬롯 자리에 상품을 넣은 배치.
 * depthAnchor: −1 = 뒷면 고정(벽 쪽, 기본), 1 = 앞면 고정, 0 = 가운데
 * widthAnchor: −1 = 왼쪽 면 고정, 1 = 오른쪽 면 고정, 0 = 가운데(기본) — 가구 정면에 서서 볼 때
 */
export function placeInSlot(slot: Placement, item: MarketFurnitureItem, depthAnchor: Anchor = -1, widthAnchor: Anchor = 0): Placement {
  const f = frontDir(slot.rotationDeg)
  const left = { x: -f.z, z: f.x }
  // 뒷면 고정이면 늘어난 깊이만큼 앞(+f)으로, 앞면 고정이면 뒤로 반만큼 이동
  const dShift = (-depthAnchor * (item.dimensions.depth - slot.dimensions.depth)) / 2
  // 왼쪽 면 고정이면 늘어난 폭만큼 오른쪽(−left)으로
  const wShift = (-widthAnchor * (item.dimensions.width - slot.dimensions.width)) / 2
  return {
    ...slot,
    source: 'catalog',
    catalogItemId: item.itemId,
    category: item.category,
    dimensions: item.dimensions,
    position: {
      x: Math.round(slot.position.x + f.x * dShift + left.x * wShift),
      z: Math.round(slot.position.z + f.z * dShift + left.z * wShift),
    },
  }
}

/** 시도 순서: 뒷면 벽 붙이기 우선, 폭은 가운데 → 양옆 */
const ANCHORS: [Anchor, Anchor][] = [
  [-1, 0], [-1, -1], [-1, 1], [1, 0], [1, -1], [1, 1], [0, 0], [0, -1], [0, 1],
]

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
      // 벽에 붙이는 방향을 바꿔 가며 처음으로 충돌 없는 자리를 쓴다
      for (const [d, w] of ANCHORS) {
        const placement = placeInSlot(slot, item, d, w)
        if (!findViolations(room, [...others, placement]).some((v) => v.instanceId === slot.instanceId)) {
          return [{ item, placement, margin: sideMargins(room, others, placement) }]
        }
      }
      return []
    })
    .sort((a, b) => Math.min(b.margin.left, b.margin.right) - Math.min(a.margin.left, a.margin.right) || a.item.price.amount - b.item.price.amount)
}

/** 배치안에 들어간 실제 상품 합계 (원) */
export function totalPrice(layout: FurnitureLayout, catalog: MarketFurnitureItem[]) {
  const byId = new Map(catalog.map((c) => [c.itemId, c]))
  return layout.placements.reduce((sum, p) => sum + (p.catalogItemId ? byId.get(p.catalogItemId)?.price.amount ?? 0 : 0), 0)
}

/**
 * M3-6 예산: 이 자리(slot)에 쓸 수 있는 최대 가격.
 * = 예산 − (다른 자리에 이미 고른 상품 합계). 지금 자리에 고른 상품 값은 빼지 않는다(바꿔 끼울 수 있게).
 * 예산이 없으면 Infinity.
 */
export function maxPriceForSlot(layout: FurnitureLayout, catalog: MarketFurnitureItem[], budget: number | null, slotId: string) {
  if (budget == null) return Infinity
  const others = { ...layout, placements: layout.placements.filter((p) => p.instanceId !== slotId) }
  return budget - totalPrice(others, catalog)
}

/** 예산 안/밖으로 나눈다 */
export function splitByBudget<T extends { item: MarketFurnitureItem }>(list: T[], maxPrice: number) {
  return {
    within: list.filter((f) => f.item.price.amount <= maxPrice),
    over: list.filter((f) => f.item.price.amount > maxPrice),
  }
}
