import { describe, expect, it } from 'vitest'
import r1 from '@schema/fixtures/rooms/real-room-01.json'
import r2 from '@schema/fixtures/rooms/real-room-02.json'
import r3 from '@schema/fixtures/rooms/real-room-03.json'
import roomSample from '@schema/fixtures/room.sample.json'
import type { Placement, RoomData } from '../types/schema'
import { findViolations, isUnmovedExisting } from './collision'
import { layoutFromRoom } from './layoutFromRoom'

const real = [r1, r2, r3] as unknown as RoomData[]

describe('실측(LiDAR) 방 — 스캔 오차 허용', () => {
  for (const room of real) {
    it(`${room.name}: 스캔 그대로 열면 위반 없음`, () => {
      expect(findViolations(room, layoutFromRoom(room).placements)).toEqual([])
    })
  }

  it('기존 가구를 움직이면 다시 검사한다 (방 1 수납장을 침대 쪽으로)', () => {
    const room = real[0]
    const ps = layoutFromRoom(room).placements
    const storage = ps.find((p) => p.category === 'storage')!
    expect(isUnmovedExisting(room, storage)).toBe(true)
    const moved: Placement = { ...storage, position: { x: 600, z: 600 } } // 침대(x 1~1124, z 0~2022) 한가운데
    const v = findViolations(room, ps.map((p) => (p === storage ? moved : p)))
    expect(v.map((x) => x.instanceId)).toContain(storage.instanceId)
  })

  it('LiDAR 방은 벽을 20mm까지 넘어도 OK, 21mm부터 위반', () => {
    // 실측 방은 벽이 살짝 기울어 있어서(예: 방 2 왼쪽 벽 x 0→22) 반듯한 3200×4800 방을 lidar로 바꿔 확인
    const room = { ...(roomSample as RoomData), source: 'lidar', fixtures: [] } as RoomData
    const box = (x: number): Placement => ({
      instanceId: 'n', source: 'custom', catalogItemId: null, category: 'desk',
      dimensions: { width: 1000, depth: 600, height: 700 }, position: { x, z: 1000 }, rotationDeg: 0, locked: false,
    })
    expect(findViolations(room, [box(500 - 20)])).toEqual([]) // minX = −20
    expect(findViolations(room, [box(500 - 21)]).map((v) => v.code)).toEqual(['WALL_OVERLAP'])
  })

  it('치수 입력(manual)·템플릿 방은 오차 허용 없음 (1mm도 위반)', () => {
    const manual = { ...(roomSample as RoomData), source: 'manual', fixtures: [] } as RoomData
    const p: Placement = {
      instanceId: 'n', source: 'custom', catalogItemId: null, category: 'desk',
      dimensions: { width: 1000, depth: 600, height: 700 }, position: { x: 499, z: 2400 }, rotationDeg: 0, locked: false,
    }
    expect(findViolations(manual, [p]).map((v) => v.code)).toEqual(['WALL_OVERLAP'])
  })
})

describe('의자는 책상·테이블 밑으로', () => {
  const room = { ...(roomSample as RoomData), source: 'manual' } as RoomData
  const desk: Placement = {
    instanceId: 'desk', source: 'custom', catalogItemId: null, category: 'desk',
    dimensions: { width: 1200, depth: 600, height: 730 }, position: { x: 1600, z: 2400 }, rotationDeg: 0, locked: false,
  }
  it('의자가 책상 밑에 반쯤 들어가도 위반 아님', () => {
    const chair: Placement = { ...desk, instanceId: 'chair', category: 'chair', dimensions: { width: 500, depth: 500, height: 850 }, position: { x: 1600, z: 2700 } }
    expect(findViolations(room, [desk, chair])).toEqual([])
  })
  it('수납장이 책상과 겹치면 위반', () => {
    const storage: Placement = { ...desk, instanceId: 'st', category: 'storage', dimensions: { width: 500, depth: 400, height: 900 }, position: { x: 1600, z: 2700 } }
    expect(findViolations(room, [desk, storage]).map((v) => v.code)).toEqual(['FURNITURE_OVERLAP', 'FURNITURE_OVERLAP'])
  })
})
