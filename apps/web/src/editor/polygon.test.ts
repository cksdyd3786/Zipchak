import Ajv2020 from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { describe, expect, it } from 'vitest'
import roomSchema from '@schema/room.schema.json'
import tpl6 from '@schema/fixtures/templates/tpl-6py-studio.json'
import type { RoomData } from '../types/schema'
import {
  addVertex, buildRoomFromPoly, moveVertex, normalize, removeVertex, roomToPolyForm, signedArea, validatePoly, wallLength, type PolyForm,
} from './polygon'

const ajv = new Ajv2020({ allErrors: true, strict: false })
addFormats(ajv)
const validate = ajv.compile(roomSchema)
const L = tpl6 as RoomData

const rect = (): PolyForm => ({
  name: '네모', ceilingHeight: 2400,
  points: [{ x: 0, z: 0 }, { x: 3000, z: 0 }, { x: 3000, z: 4000 }, { x: 0, z: 4000 }],
  openings: [],
})

describe('6평 ㄱ자 템플릿 (완료 기준: 편집 가능)', () => {
  it('폼으로 바뀌고 오류가 없다', () => {
    const f = roomToPolyForm(L)!
    expect(f.points).toHaveLength(6)
    expect(validatePoly(f)).toEqual([])
  })

  it('그대로 저장하면 스키마 통과 + 문·창문·벽이 원본과 같다 + source: template 유지', () => {
    const room = buildRoomFromPoly(roomToPolyForm(L)!, { base: L })
    validate(room)
    expect(validate.errors ?? []).toEqual([])
    expect(room.source).toBe('template')
    expect(room.sourceMeta?.templateId).toBe(L.sourceMeta?.templateId)
    expect(room.floorPolygon).toEqual(L.floorPolygon)
    const pick = (r: RoomData) => r.openings.map((o) => [o.type, r.walls.find((w) => w.id === o.wallId)!.start, o.offset, o.width]).sort()
    expect(pick(room)).toEqual(pick(L))
  })

  it('안쪽 모서리를 옮기면 벽 길이가 바뀐다 (3200,1600 → 2800,1600)', () => {
    const f = moveVertex(roomToPolyForm(L)!, 2, { x: 2810, z: 1590 })
    expect(f.points[2]).toEqual({ x: 2800, z: 1600 }) // 50mm 스냅
    expect(wallLength(f.points, 2)).toBe(1800) // 2800 → 4600
  })
})

describe('꼭짓점 추가·삭제', () => {
  it('변 가운데에 추가하면 꼭짓점 5개, 그 변의 뒤쪽 문은 새 벽으로 옮겨진다', () => {
    const f: PolyForm = { ...rect(), openings: [{ key: 'd', type: 'door', wallIndex: 0, offset: 2000, width: 800, height: 2100, sillHeight: 0, facing: null, hingeSide: 'left', opensInward: true }] }
    const g = addVertex(f, 0) // (1500, 0) 추가
    expect(g.points).toHaveLength(5)
    expect(g.points[1]).toEqual({ x: 1500, z: 0 })
    expect(g.openings[0]).toMatchObject({ wallIndex: 1, offset: 500 })
  })

  it('8개면 더 안 늘어난다', () => {
    let f = rect()
    for (let i = 0; i < 10; i++) f = addVertex(f, 0)
    expect(f.points).toHaveLength(8)
  })

  it('삭제하면 두 벽이 합쳐지고 문 거리는 이어서 잰다', () => {
    const f = addVertex(rect(), 0) // 0:(0,0) 1:(1500,0) 2:(3000,0) …
    const withDoor: PolyForm = { ...f, openings: [{ key: 'd', type: 'door', wallIndex: 1, offset: 200, width: 800, height: 2100, sillHeight: 0, facing: null, hingeSide: 'left', opensInward: true }] }
    const g = removeVertex(withDoor, 1)
    expect(g.points).toHaveLength(4)
    expect(g.openings[0]).toMatchObject({ wallIndex: 0, offset: 1700 })
  })

  it('3개 아래로는 안 지워진다', () => {
    const tri: PolyForm = { ...rect(), points: [{ x: 0, z: 0 }, { x: 3000, z: 0 }, { x: 0, z: 3000 }] }
    expect(removeVertex(tri, 0).points).toHaveLength(3)
  })
})

describe('validatePoly', () => {
  it('꼬인 모양(나비넥타이)은 오류', () => {
    const bow: PolyForm = { ...rect(), points: [{ x: 0, z: 0 }, { x: 3000, z: 3000 }, { x: 3000, z: 0 }, { x: 0, z: 3000 }] }
    expect(validatePoly(bow).map((e) => e.message).join()).toContain('엇갈려요')
  })
  it('300mm보다 짧은 벽은 오류', () => {
    const f = moveVertex(rect(), 1, { x: 200, z: 0 })
    expect(validatePoly(f).some((e) => e.target === 'wall:0')).toBe(true)
  })
  it('문이 벽 밖으로 나가면 오류', () => {
    const f: PolyForm = { ...rect(), openings: [{ key: 'd', type: 'door', wallIndex: 0, offset: 2500, width: 800, height: 2100, sillHeight: 0, facing: null, hingeSide: 'left', opensInward: true }] }
    expect(validatePoly(f).map((e) => e.target)).toEqual(['d'])
  })
})

describe('normalize / 저장', () => {
  it('원점이 (0,0)이 아니면 옮기고, 반시계면 시계 방향으로 뒤집는다', () => {
    const ccw = [{ x: 100, z: 100 }, { x: 100, z: 2100 }, { x: 3100, z: 2100 }, { x: 3100, z: 100 }]
    expect(signedArea(ccw)).toBeLessThan(0)
    const { points, reversed } = normalize(ccw)
    expect(reversed).toBe(true)
    expect(points[0]).toEqual({ x: 0, z: 0 })
    expect(signedArea(points)).toBeGreaterThan(0)
  })

  it('뒤집혀도 문 위치(월드 좌표)는 그대로', () => {
    // 반시계 사각형의 벽 0 = (0,0)→(0,2000) 왼쪽 벽. 거리 300, 폭 800 → z 300~1100
    const f: PolyForm = {
      name: 'x', ceilingHeight: 2400,
      points: [{ x: 0, z: 0 }, { x: 0, z: 2000 }, { x: 3000, z: 2000 }, { x: 3000, z: 0 }],
      openings: [{ key: 'd', type: 'door', wallIndex: 0, offset: 300, width: 800, height: 2100, sillHeight: 0, facing: null, hingeSide: 'left', opensInward: true }],
    }
    const room = buildRoomFromPoly(f)
    const o = room.openings[0]
    const w = room.walls.find((x) => x.id === o.wallId)!
    const dz = Math.sign(w.end.z - w.start.z)
    const z0 = w.start.z + dz * o.offset
    const z1 = z0 + dz * o.width
    expect(w.start.x).toBe(0)
    expect([Math.min(z0, z1), Math.max(z0, z1)]).toEqual([300, 1100])
    validate(room)
    expect(validate.errors ?? []).toEqual([])
  })
})
