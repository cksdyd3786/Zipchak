import { describe, expect, it } from 'vitest'
import catalogJson from '@schema/fixtures/catalog.json'
import roomSample from '@schema/fixtures/room.sample.json'
import type { FurnitureLayout, MarketFurnitureItem, Placement, RoomData } from '../types/schema'
import { fitsForSlot, placeInSlot, sideMargins, slotsOf, totalPrice } from './fit'

const room = roomSample as RoomData
const catalog = catalogJson as unknown as MarketFurnitureItem[]
const micke = catalog.find((c) => c.itemId === 'cat_desk_micke_730')! // 730×500

// 3200×4800 방 오른쪽 벽(x=3200)에 등을 붙인 책상 슬롯: 회전 270(정면 −X), 1200×600
const slot: Placement = {
  instanceId: 'slot_desk', source: 'custom', catalogItemId: null, category: 'desk',
  dimensions: { width: 1200, depth: 600, height: 730 }, position: { x: 2900, z: 1500 }, rotationDeg: 270, locked: false,
}
const layout = (placements: Placement[]): FurnitureLayout => ({
  schemaVersion: '1.0', layoutId: 'lay_t', roomId: room.roomId, title: 't', placements,
})

describe('placeInSlot', () => {
  it('뒷면(벽 x=3200)은 그대로 두고 깊이 차이만큼 앞뒤 위치를 맞춘다', () => {
    const p = placeInSlot(slot, micke)
    // 슬롯 뒷면 x = 2900 + 300 = 3200 → MICKE 깊이 500이면 중심 x = 3200 − 250 = 2950
    expect(p.position).toEqual({ x: 2950, z: 1500 })
    expect(p).toMatchObject({ source: 'catalog', catalogItemId: micke.itemId, dimensions: micke.dimensions })
  })
})

describe('sideMargins', () => {
  // MICKE를 슬롯에 넣으면 회전 270이라 바닥 = x 2700~3200, z 1135~1865.
  // 정면 f = −X → 정면에 서서 보면 왼쪽 = (−f.z, f.x) = −Z, 오른쪽 = +Z
  it('주변이 비어 있으면 양쪽 모두 cap(500)', () => {
    expect(sideMargins(room, [], placeInSlot(slot, micke))).toEqual({ left: 500, right: 500 })
  })

  it('오른쪽(+Z)에 선반이 z 1900부터 있으면 오른쪽 여유 30 (10mm 단위, 35mm 중)', () => {
    const shelf: Placement = { ...slot, instanceId: 'shelf', category: 'shelf', catalogItemId: 'x', source: 'catalog',
      dimensions: { width: 400, depth: 300, height: 1000 }, position: { x: 3000, z: 2100 }, rotationDeg: 0 } // x 2800~3200, z 1950~2250
    const m = sideMargins(room, [{ ...shelf, position: { x: 3000, z: 2050 } }], placeInSlot(slot, micke)) // z 1900~2200
    expect(m).toEqual({ left: 500, right: 30 })
  })
})

describe('fitsForSlot', () => {
  it('책상 슬롯에는 책상 카테고리만, 들어가는 것만', () => {
    const fits = fitsForSlot(room, layout([slot]), slot, catalog)
    expect(fits.length).toBeGreaterThan(0)
    expect(fits.every((f) => f.item.category === 'desk')).toBe(true)
  })

  it('옆 침대 때문에 넓은 책상은 빠진다', () => {
    const bed: Placement = { ...slot, instanceId: 'bed', category: 'bed', catalogItemId: 'b', source: 'catalog',
      dimensions: { width: 1100, depth: 2000, height: 450 }, position: { x: 2650, z: 2900 }, rotationDeg: 0 } // z 1900~3900
    const all = fitsForSlot(room, layout([slot]), slot, catalog).map((f) => f.item.itemId)
    const near = fitsForSlot(room, layout([slot, bed]), slot, catalog).map((f) => f.item.itemId)
    expect(near.length).toBeLessThan(all.length)
    expect(near).toContain(micke.itemId)
  })
})

describe('slotsOf / totalPrice', () => {
  it('catalogItemId 없는 새 가구만 슬롯', () => {
    const chosen = placeInSlot(slot, micke)
    expect(slotsOf(layout([slot])).map((s) => s.instanceId)).toEqual(['slot_desk'])
    expect(slotsOf(layout([chosen]))).toEqual([])
  })
  it('합계는 고른 상품 가격의 합', () => {
    expect(totalPrice(layout([placeInSlot(slot, micke)]), catalog)).toBe(micke.price.amount)
  })
})

describe('크기가 더 큰 상품 (앵커 바꾸기)', () => {
  // 왼쪽 아래 모서리 침대 자리: 회전 180(정면 −Z, 등은 아래쪽 벽 z=4800), 1100×2000 → 바닥 x 0~1100, z 2800~4800
  // (위쪽 모서리는 라디에이터가 있어서 아래쪽으로)
  const bedSlot: Placement = {
    instanceId: 'slot_bed', source: 'custom', catalogItemId: null, category: 'bed',
    dimensions: { width: 1100, depth: 2000, height: 450 }, position: { x: 550, z: 3800 }, rotationDeg: 180, locked: false,
  }
  const big = catalog.find((c) => c.itemId === 'cat_bed_vevelstad_1200')! // 1260×2070

  it('기본(뒷면 고정·폭 가운데)이면 왼쪽 벽(x=0)을 뚫는다', () => {
    const p = placeInSlot(bedSlot, big)
    expect(p.position.x - big.dimensions.width / 2).toBeLessThan(0)
  })

  it('fitsForSlot은 벽 쪽 면을 붙여서라도 넣는다 → 바닥 x 0~1260, 등은 z=4800', () => {
    const fit = fitsForSlot(room, layout([bedSlot]), bedSlot, catalog).find((f) => f.item.itemId === big.itemId)
    expect(fit).toBeDefined()
    expect(fit!.placement.position.x - big.dimensions.width / 2).toBe(0)
    expect(fit!.placement.position.z + big.dimensions.depth / 2).toBe(4800)
  })
})
