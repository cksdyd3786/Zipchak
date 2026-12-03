import { afterEach, expect, it, vi } from 'vitest'
import type { FurnitureLayout } from '../types/schema'
import { applyPostitReview, createPostit, loadSavedPostits, reviewPostit, type PostitDraft, type ProposalReview } from './postitApi'

const owner = { apiUrl: 'http://test.local/', role: 'owner', accessToken: 'owner-token' } as const
const layout: FurnitureLayout = {
  schemaVersion: '1.0', layoutId: 'lay_test', roomId: 'room_test', title: '방', version: 3, placements: [], postits: [],
}
const draft: PostitDraft = {
  type: 'guestbook', text: '안녕하세요', color: 'yellow',
  anchor: { targetType: 'wall', targetId: 'wall_test', point: { x: 0, y: 800, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
}
const review: ProposalReview = { previewLayout: layout, analysis: { score: 89 }, violations: [] }

afterEach(() => vi.unstubAllGlobals())

it.each(['yellow', 'pink', 'blue', 'green', 'purple'] as const)('writes a %s note with the invite token and preserves its color', async (color) => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ...draft, color, postitId: 'pin_saved' }, { status: 201 }))
  vi.stubGlobal('fetch', fetchMock)

  const result = await createPostit({ apiUrl: owner.apiUrl, role: 'guest', permission: 'postit', inviteToken: 'guest-token' }, layout.layoutId, { ...draft, color })

  const [url, request] = fetchMock.mock.calls[0]
  expect(url).toBe('http://test.local/layouts/lay_test/postits')
  expect(request?.method).toBe('POST')
  expect(new Headers(request?.headers).get('X-Invite-Token')).toBe('guest-token')
  expect(JSON.parse(String(request?.body))).toEqual({ ...draft, color })
  expect(result).toMatchObject({ postitId: 'pin_saved', color })
})

it('reviews without writing and applies only with the version that was inspected', async () => {
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(review))
    .mockResolvedValueOnce(Response.json({ ...layout, version: 4 }))
  vi.stubGlobal('fetch', fetchMock)

  const result = await reviewPostit(owner, layout.layoutId, 'pin_saved')
  const [previewUrl, previewRequest] = fetchMock.mock.calls[0]
  expect(previewUrl).toBe('http://test.local/layouts/lay_test/postits/pin_saved/preview')
  expect(previewRequest?.method).toBe('POST')
  expect(new Headers(previewRequest?.headers).get('Authorization')).toBe('Bearer owner-token')
  expect(fetchMock).toHaveBeenCalledTimes(1)

  const saved = await applyPostitReview(owner, layout, result)
  const [applyUrl, applyRequest] = fetchMock.mock.calls[1]
  expect(applyUrl).toBe('http://test.local/layouts/lay_test')
  expect(applyRequest?.method).toBe('PUT')
  expect(JSON.parse(String(applyRequest?.body))).toMatchObject({ version: 3, analysis: { score: 89 } })
  expect(saved.version).toBe(4)
})

it('surfaces conflicts so an outdated proposal is not silently overwritten', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 409 })))
  await expect(applyPostitReview(owner, layout, review)).rejects.toMatchObject({ status: 409 })
})

it('reloads saved post-its with a view-only invite and supports cancellation', async () => {
  const postit = { ...draft, postitId: 'pin_saved', resolved: false }
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ...layout, postits: [postit] }))
  vi.stubGlobal('fetch', fetchMock)
  const { signal } = new AbortController()
  const guest = { apiUrl: owner.apiUrl, role: 'guest', permission: 'view', inviteToken: 'view-token' } as const

  await expect(loadSavedPostits(guest, layout.layoutId, signal)).resolves.toEqual([postit])
  const [url, request] = fetchMock.mock.calls[0]
  expect(url).toBe('http://test.local/layouts/lay_test')
  expect(request).toMatchObject({ method: 'GET', signal })
  expect(new Headers(request?.headers).get('X-Invite-Token')).toBe('view-token')
})
