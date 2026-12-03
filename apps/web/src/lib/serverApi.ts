// 주인용 서버 API (M0-1 로그인, M0-2 방·배치안 저장/불러오기). 계약: docs/openapi.yaml
import type { FurnitureLayout, RoomData } from '../types/schema'

export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') || null

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(path: string, token: string | null, init: RequestInit = {}): Promise<T> {
  if (!API_URL) throw new ApiError(0, 'API 서버 주소(VITE_API_URL)가 설정되지 않았어요')
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  })
  if (!res.ok) {
    let msg = `${res.status}`
    try {
      const body = await res.json()
      msg = body?.error?.message ?? body?.message ?? msg
    } catch {
      /* 본문 없음 */
    }
    throw new ApiError(res.status, msg)
  }
  return res.json() as Promise<T>
}

export const login = (email: string, password: string) =>
  call<{ accessToken: string; user: { userId: string; displayName: string } }>('/auth/login', null, {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })

export const getRoom = (roomId: string, token: string, signal?: AbortSignal) =>
  call<RoomData>(`/rooms/${encodeURIComponent(roomId)}`, token, { signal })

export const listLayouts = (roomId: string, token: string, signal?: AbortSignal) =>
  call<FurnitureLayout[]>(`/rooms/${encodeURIComponent(roomId)}/layouts`, token, { signal })

/** 방 저장. roomId·ownerId·시간은 서버가 새로 채운다 → 응답의 roomId 를 써야 한다 */
export const createRoom = (room: RoomData, token: string) =>
  call<RoomData>('/rooms', token, { method: 'POST', body: JSON.stringify(room) })

export const createLayout = (roomId: string, layout: FurnitureLayout, token: string) =>
  call<FurnitureLayout>(`/rooms/${encodeURIComponent(roomId)}/layouts`, token, {
    method: 'POST',
    body: JSON.stringify({ ...layout, roomId }),
  })
