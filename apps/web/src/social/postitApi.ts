import type { FurnitureLayout, Point2, Point3, RotationDeg } from '../types/schema'

export const socialApiUrl = (import.meta.env.VITE_API_URL ?? 'http://localhost:4000').replace(/\/$/, '')

export type PostitSession = { apiUrl: string } & (
  | { role: 'owner'; accessToken: string }
  | { role: 'guest'; inviteToken: string; permission: 'view' | 'postit' }
)

export type PostitAnchor = {
  targetType: 'wall' | 'floor' | 'furniture' | 'opening'
  targetId: string | null
  furnitureInstanceId?: string | null
  point: Point3
  normal: Point3
}

export type PlacementProposal = {
  furnitureInstanceId: string
  suggestedPosition: Point2
  suggestedRotationDeg: RotationDeg
}

export type PostitColor = 'yellow' | 'pink' | 'blue' | 'green' | 'purple'

export type PostitDraft = {
  type: 'guestbook' | 'proposal'
  text: string
  color: PostitColor
  anchor: PostitAnchor
  proposal?: PlacementProposal
}

export type SavedPostit = Omit<PostitDraft, 'proposal'> & {
  postitId: string
  resolved: boolean
  proposal?: PlacementProposal | null
}

export type ProposalReview = {
  previewLayout: FurnitureLayout
  violations: { code: string; instanceId: string; message: string }[]
  analysis: { score: number } | null
}

export class PostitApiError extends Error {
  readonly status: number

  constructor(status: number) {
    super(`Post-it request failed: ${status}`)
    this.status = status
  }
}

function layoutPath(layoutId: string) {
  return `/layouts/${encodeURIComponent(layoutId)}`
}

async function request<T>(session: PostitSession, path: string, method: 'GET' | 'POST' | 'PUT', body?: object, signal?: AbortSignal): Promise<T> {
  const headers = new Headers(session.role === 'owner'
    ? { Authorization: `Bearer ${session.accessToken}` }
    : { 'X-Invite-Token': session.inviteToken })
  if (body) headers.set('Content-Type', 'application/json')
  const response = await fetch(`${session.apiUrl.replace(/\/$/, '')}${path}`, {
    method, headers, signal, body: body ? JSON.stringify(body) : undefined,
  })
  if (!response.ok) throw new PostitApiError(response.status)
  return response.json()
}

export async function loadSavedPostits(session: PostitSession, layoutId: string, signal: AbortSignal) {
  const layout = await request<{ postits: SavedPostit[] }>(session, layoutPath(layoutId), 'GET', undefined, signal)
  return layout.postits
}

export function createPostit(session: PostitSession, layoutId: string, draft: PostitDraft) {
  return request<SavedPostit>(session, `${layoutPath(layoutId)}/postits`, 'POST', draft)
}

type OwnerSession = Extract<PostitSession, { role: 'owner' }>

export function reviewPostit(session: OwnerSession, layoutId: string, postitId: string) {
  return request<ProposalReview>(session, `${layoutPath(layoutId)}/postits/${encodeURIComponent(postitId)}/preview`, 'POST')
}

export function applyPostitReview(session: OwnerSession, current: FurnitureLayout, review: ProposalReview) {
  const { version } = review.previewLayout
  if (review.previewLayout.layoutId !== current.layoutId || typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) {
    throw new Error('The current layout version is missing')
  }
  return request<FurnitureLayout>(session, layoutPath(current.layoutId), 'PUT', {
    ...current, placements: review.previewLayout.placements, analysis: review.analysis, version,
  })
}
