import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { describe, expect, it } from 'vitest'
import layoutSchema from '@schema/furniture-layout.schema.json'
import roomSample from '@schema/fixtures/room.sample.json'
import tpl4 from '@schema/fixtures/templates/tpl-4py-studio.json'
import tpl6 from '@schema/fixtures/templates/tpl-6py-studio.json'
import { findViolations } from '../layout/collision'
import type { RoomData } from '../types/schema'
import { itemsFor, mockRecommend } from './mockRecommend'

const ajv = new Ajv2020({ allErrors: true, strict: false })
addFormats(ajv)
const validate = ajv.compile(layoutSchema)
const answers = { deskHours: 'gt4', guests: 'monthly', sleepSensitivity: 'some', stuff: 'normal', monitors: '1' }

describe('mockRecommend', () => {
  for (const [name, r] of [['room.sample', roomSample], ['4평', tpl4], ['6평 ㄱ자', tpl6]] as const) {
    const room = r as RoomData
    const layouts = mockRecommend(room, answers, new Date('2026-11-25T00:00:00Z'))

    it(`${name}: 배치안 3개, 모두 스키마 통과`, () => {
      expect(layouts).toHaveLength(3)
      for (const l of layouts) {
        validate(l)
        expect(validate.errors ?? []).toEqual([])
      }
    })

    it(`${name}: 하드 충돌(벽·고정물·가구 겹침) 없음`, () => {
      for (const l of layouts) expect(findViolations(room, l.placements)).toEqual([])
    })
  }

  it('책상 4시간 이상이면 작업 집중형이 1순위', () => {
    expect(mockRecommend(roomSample as RoomData, answers)[0].title).toBe('작업 집중형')
  })

  it('세 배치안 이름이 서로 다르다', () => {
    expect(new Set(mockRecommend(tpl4 as RoomData, answers).map((l) => l.title)).size).toBe(3)
  })
})

describe('itemsFor', () => {
  it('책상 1시간 미만·물건 적음·손님 없음 → 침대만', () => {
    expect(itemsFor({ deskHours: 'lt1', stuff: 'few', guests: 'rare' }).map((i) => i.category)).toEqual(['bed'])
  })
  it('물건 많음 → 옷장·수납장, 모니터 2대 → 넓은 책상(1400)', () => {
    const items = itemsFor({ deskHours: 'gt4', stuff: 'many', guests: 'rare', monitors: '2plus' })
    expect(items.map((i) => i.category)).toEqual(['bed', 'wardrobe', 'desk', 'storage', 'chair'])
    expect(items.find((i) => i.category === 'desk')!.dimensions.width).toBe(1400)
  })
})
