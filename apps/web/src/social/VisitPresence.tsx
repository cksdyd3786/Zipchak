import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Html } from '@react-three/drei'
import { io, type Socket } from 'socket.io-client'
import type { PostitDraft, SavedPostit } from './postitApi'

type Visitor = {
  visitorId: string
  displayName: string
  position: { x: number; y: number; z: number }
  yawDeg: number
}

export type VisitConnection = { layoutId: string; token: string; nickname: string; demo?: boolean; role?: 'owner' }
type PostitReply = { postit: SavedPostit } | { error: string }
export type VisitPostits = {
  add: (draft: PostitDraft) => Promise<PostitReply> | undefined
  resolve: (postitId: string) => Promise<PostitReply> | undefined
  notifySaved: (postitId: string) => void
}

export function VisitPresence({ connection, children, postitsRef, onPostit, syncPostits, onReadOnly }: {
  connection: VisitConnection
  children: ReactNode
  postitsRef?: RefObject<VisitPostits | null>
  onReadOnly?: (readOnly: boolean) => void
  onPostit?: (postit: SavedPostit) => void
  syncPostits?: (signal: AbortSignal) => void
}) {
  const { layoutId, token, nickname, demo, role } = connection
  const socketRef = useRef<Socket | null>(null)
  const lastSent = useRef(-Infinity)
  const [visitors, setVisitors] = useState<Record<string, Visitor>>({})

  useEffect(() => {
    const origin = import.meta.env.VITE_REALTIME_URL ?? 'http://localhost:4100'
    const socket = io(new URL('/room', origin).href, {
      reconnectionAttempts: 5,
    })
    let syncRequest: AbortController | undefined
    function refreshPostits() {
      if (!syncPostits) return
      syncRequest?.abort()
      syncRequest = new AbortController()
      syncPostits(syncRequest.signal)
    }

    socket.on('connect', async () => {
      const connectionId = socket.id
      try {
        const result = await socket.timeout(3000).emitWithAck('room:join', { layoutId, token, displayName: nickname, demo, role })
        if (result.layoutId === layoutId && socket.connected && socket.id === connectionId) {
          socketRef.current = socket
          onReadOnly?.(Boolean(result.readOnly))
          refreshPostits()
        }
      } catch {
        if (socket.id === connectionId) socketRef.current = null
      }
    })
    socket.io.on('reconnect_failed', refreshPostits)
    if (onPostit) {
      socket.on('postit:added', onPostit)
      socket.on('postit:resolved', onPostit)
    }
    socket.on('room:access', ({ readOnly }: { readOnly: boolean }) => onReadOnly?.(readOnly))
    socket.on('room:state', ({ visitors }: { visitors: Visitor[] }) => {
      setVisitors(Object.fromEntries(visitors.map((visitor) => [visitor.visitorId, visitor])))
    })
    if (postitsRef) postitsRef.current = {
      add: (draft) => socketRef.current?.timeout(8500).emitWithAck('postit:add', draft),
      resolve: (postitId) => socketRef.current?.timeout(4500).emitWithAck('postit:resolve', { postitId }),
      notifySaved: (postitId) => socketRef.current?.emit('postit:saved', postitId),
    }
    socket.on('presence:broadcast', (visitor: Visitor) => {
      setVisitors((current) => ({ ...current, [visitor.visitorId]: visitor }))
    })
    socket.on('presence:left', (visitorId: string) => {
      setVisitors((current) => {
        const next = { ...current }
        delete next[visitorId]
        return next
      })
    })
    socket.on('disconnect', () => {
      socketRef.current = null
      setVisitors({})
    })
    return () => {
      socketRef.current = null
      if (postitsRef) postitsRef.current = null
      socket.io.off('reconnect_failed', refreshPostits)
      syncRequest?.abort()
      socket.disconnect()
    }
  }, [layoutId, token, nickname, demo, role, postitsRef, onPostit, onReadOnly, syncPostits])

  return (
    <>
      <group onPointerMove={({ point }) => {
        const now = performance.now()
        if (!socketRef.current || now - lastSent.current < 100) return
        lastSent.current = now
        socketRef.current.volatile.emit('presence:update', {
          position: { x: Math.round(point.x * 1000), y: 0, z: Math.round(point.z * 1000) },
          yawDeg: 0,
          viewMode: 'quarter',
        })
      }}>
        {children}
      </group>
      {Object.values(visitors).map(({ visitorId, displayName, position }) => (
        <group key={visitorId} position={[position.x / 1000, position.y / 1000 + 0.1, position.z / 1000]}>
          <mesh raycast={() => null}>
            <sphereGeometry args={[0.09, 12, 8]} />
            <meshBasicMaterial color="#7f9eff" />
          </mesh>
          <Html center position={[0, 0.2, 0]} style={{ pointerEvents: 'none' }}>
            <span style={{ whiteSpace: 'nowrap', background: '#20243a', color: 'white', padding: '3px 7px', borderRadius: 6, fontSize: 12 }}>
              {displayName}
            </span>
          </Html>
        </group>
      ))}
    </>
  )
}
