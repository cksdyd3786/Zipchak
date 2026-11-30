import { describe, expect, it } from 'vitest'
import catalogJson from '@schema/fixtures/catalog.json'
import type { FurnitureLayout, MarketFurnitureItem, Placement } from '../types/schema'
import { maxPriceForSlot, placeInSlot, splitByBudget, totalPrice } from './fit'

const catalog = catalogJson as unknown as MarketFurnitureItem[]
const micke = catalog.find((c) => c.itemId === 'cat_desk_micke_730')! // 69,900원
const slot = (id: string, category: string): Placement => ({
  instanceId: id, source: 'custom', catalogItemId: null, category,
  dimensions: { width: 1200, depth: 600, height: 730 }, position: { x: 1000, z: 1000 }, rotationDeg: 0, locked: false,
})
const layout = (placements: Placement[]): FurnitureLayout => ({ schemaVersion: '1.0', layoutId: 'l', roomId: 'r', title: 't', placements })

describe('M3-6 예산', () => {
  const desk = placeInSlot(slot('desk', 'desk'), micke)
  const l = layout([desk, slot('bed', 'bed')])

  it('예산이 없으면 제한 없음', () => {
    expect(maxPriceForSlot(l, catalog, null, 'bed')).toBe(Infinity)
  })

  it('다른 자리에 고른 상품 값을 뺀 만큼 쓸 수 있다 (300,000 − 69,900 = 230,100)', () => {
    expect(maxPriceForSlot(l, catalog, 300000, 'bed')).toBe(230100)
  })

  it('지금 자리에 고른 상품 값은 빼지 않는다 (바꿔 끼우기)', () => {
    expect(maxPriceForSlot(l, catalog, 300000, 'desk')).toBe(300000)
  })

  it('예산 안·밖으로 나눈다 (경계값 포함)', () => {
    const list = catalog.filter((c) => c.category === 'desk').map((item) => ({ item }))
    const { within, over } = splitByBudget(list, micke.price.amount)
    expect(within.every((f) => f.item.price.amount <= micke.price.amount)).toBe(true)
    expect(within.map((f) => f.item.itemId)).toContain(micke.itemId)
    expect(within.length + over.length).toBe(list.length)
  })

  it('총액은 고른 상품 가격 합', () => {
    expect(totalPrice(l, catalog)).toBe(69900)
  })
})
