import { describe, expect, it } from 'vitest'
import type { FurnitureLayout } from '../types/schema'
import { latestLayout } from './latestLayout'

const L = (id: string, updatedAt: string, createdAt = updatedAt) => ({ layoutId: id, updatedAt, createdAt }) as unknown as FurnitureLayout

describe('latestLayout', () => {
  it('updatedAt 가 가장 늦은 배치안, 같으면 createdAt', () => {
    expect(latestLayout([L('a', '2026-12-01T00:00:00Z'), L('b', '2026-12-02T00:00:00Z')])?.layoutId).toBe('b')
    expect(
      latestLayout([L('a', '2026-12-02T00:00:00Z', '2026-12-01T00:00:00Z'), L('b', '2026-12-02T00:00:00Z', '2026-12-01T05:00:00Z')])?.layoutId,
    ).toBe('b')
  })
  it('없으면 null', () => expect(latestLayout([])).toBeNull())
})
