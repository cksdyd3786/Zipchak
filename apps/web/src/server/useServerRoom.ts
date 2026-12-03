// /rooms/:roomId 로 들어오면 서버에서 방 + 최신 배치안을 불러온다 (iOS 업로드 완료 링크).
import { useEffect, useState } from 'react'
import { ApiError, API_URL, getRoom, listLayouts } from '../lib/serverApi'
import { setSession, useSession } from '../lib/session'
import type { FurnitureLayout, RoomData } from '../types/schema'
import { latestLayout } from './latestLayout'

export type ServerRoomState =
  | { status: 'idle' }
  | { status: 'no-api' }
  | { status: 'need-login' }
  | { status: 'loading' }
  | { status: 'not-found' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; room: RoomData; layout: FurnitureLayout | null }

export function useServerRoom(roomId: string | null): ServerRoomState {
  const session = useSession()
  const token = session?.token ?? null
  const [result, setResult] = useState<{ key: string; state: ServerRoomState } | null>(null)
  const key = `${roomId}|${token}`

  useEffect(() => {
    if (!roomId || !API_URL || !token) return
    const ac = new AbortController()
    Promise.all([getRoom(roomId, token, ac.signal), listLayouts(roomId, token, ac.signal)])
      .then(([room, layouts]) => setResult({ key, state: { status: 'loaded', room, layout: latestLayout(layouts) } }))
      .catch((err) => {
        if (ac.signal.aborted) return
        if (err instanceof ApiError && err.status === 401) {
          setSession(null)
          return
        }
        const state: ServerRoomState =
          err instanceof ApiError && err.status === 404
            ? { status: 'not-found' }
            : { status: 'error', message: err instanceof Error ? err.message : String(err) }
        setResult({ key, state })
      })
    return () => ac.abort()
  }, [roomId, token, key])

  if (!roomId) return { status: 'idle' }
  if (!API_URL) return { status: 'no-api' }
  if (!token) return { status: 'need-login' }
  if (result?.key !== key) return { status: 'loading' }
  return result.state
}
