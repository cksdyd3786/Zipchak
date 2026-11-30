import { describe, expect, it } from 'vitest'
import { weightsFromAnswers, WEIGHT_KEYS } from './weights'
import { mockRecommend } from './mockRecommend'
import roomSample from '@schema/fixtures/room.sample.json'
import type { RoomData } from '../types/schema'

describe('weightsFromAnswers (엔진 weights.json과 같은 값)', () => {
  it('답이 없으면 6항목 모두 1.0', () => {
    const w = weightsFromAnswers({})
    expect(WEIGHT_KEYS.map((k) => w[k])).toEqual([1, 1, 1, 1, 1, 1])
  })

  it('책상 4시간 이상 + 모니터 2대 → monitorGlare 1 + 0.8 + 0.5 = 2.3, daylight 1.5', () => {
    const w = weightsFromAnswers({ deskHours: 'gt4', monitors: '2plus' })
    expect(w.monitorGlare).toBe(2.3)
    expect(w.daylight).toBe(1.5)
  })

  it('손님 매주 → openness 1.8, circulation 1.3 / 거의 안 함 → openness 0.6', () => {
    expect(weightsFromAnswers({ guests: 'weekly' })).toMatchObject({ openness: 1.8, circulation: 1.3 })
    expect(weightsFromAnswers({ guests: 'rare' }).openness).toBe(0.6)
  })

  it('모르는 질문·선택지는 무시', () => {
    expect(weightsFromAnswers({ foo: 'bar', stuff: '???' })).toEqual(weightsFromAnswers({}))
  })
})

describe('mockRecommend + weights (M2-5 재추천)', () => {
  const room = roomSample as RoomData
  const answers = { deskHours: '1to4', guests: 'monthly', sleepSensitivity: 'some', stuff: 'normal', monitors: '1' }

  it('개방감을 최대로 올리면 넓은 공간형이 1순위', () => {
    const w = { ...weightsFromAnswers(answers), openness: 2 }
    expect(mockRecommend(room, answers, new Date(), w)[0].title).toBe('넓은 공간형')
  })

  it('침대 위치를 최대로 올리면 아늑한 침실형이 1순위', () => {
    const w = { ...weightsFromAnswers(answers), bedPlacement: 2 }
    expect(mockRecommend(room, answers, new Date(), w)[0].title).toBe('아늑한 침실형')
  })

  it('채광·눈부심을 올리면 작업 집중형이 1순위', () => {
    const w = { ...weightsFromAnswers(answers), daylight: 2, monitorGlare: 2 }
    expect(mockRecommend(room, answers, new Date(), w)[0].title).toBe('작업 집중형')
  })
})
