// M5-1 친구 초대 (주인 쪽 입구). 링크·QR 화면 자체는 C의 social/InvitePanel 을 그대로 쓴다.
// 1) 로그인 안 했으면 로그인 → 2) 지금 방이 서버에 없으면 방 + 지금 배치안을 저장 → 3) InvitePanel (링크·QR)
// 초대는 서버의 "최신 배치안"으로 고정되므로, 배치를 바꿨으면 [지금 배치 다시 저장] 후 새 링크를 만든다.
import { useState } from 'react'
import { API_URL, ApiError, createLayout, createRoom } from '../lib/serverApi'
import { setSession, useSession } from '../lib/session'
import { InvitePanel } from '../social/InvitePanel'
import type { FurnitureLayout, RoomData } from '../types/schema'
import { LoginForm } from './LoginForm'
import { Modal } from './Modal'

interface Props {
  room: RoomData
  /** 서버에 저장된 방이면 그 roomId */
  serverRoomId: string | null
  /** 저장할 배치안 (편집 중인 것) */
  getLayout: () => FurnitureLayout
  onSaved: (serverRoomId: string) => void
  onClose: () => void
}

const button: React.CSSProperties = {
  padding: '8px 14px', borderRadius: 6, border: 'none', cursor: 'pointer', background: '#2f6fed', color: '#fff',
}

export function InviteDialog({ room, serverRoomId, getLayout, onSaved, onClose }: Props) {
  const session = useSession()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNow, setSavedNow] = useState(false)

  async function save() {
    if (!session || pending) return
    setPending(true)
    setError(null)
    try {
      const roomId = serverRoomId ?? (await createRoom(room, session.token)).roomId
      await createLayout(roomId, getLayout(), session.token)
      setSavedNow(true)
      onSaved(roomId)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setSession(null)
      setError(err instanceof Error ? `저장 실패: ${err.message}` : '저장 실패')
    } finally {
      setPending(false)
    }
  }

  let body
  if (!API_URL) {
    body = (
      <p style={{ color: '#eee' }}>
        API 서버 주소가 없어요. <code>apps/web/.env</code> 에 <code>VITE_API_URL=http://localhost:4000</code> 을 넣고 개발 서버를 다시 켜 주세요.
      </p>
    )
  } else if (!session) {
    body = <LoginForm />
  } else if (!serverRoomId) {
    body = (
      <div style={{ color: '#eee' }}>
        <h2 style={{ margin: '0 0 6px', fontSize: 18 }}>친구 초대</h2>
        <p style={{ color: '#aaa' }}>
          친구가 보려면 방이 서버에 있어야 해요. <b>{room.name}</b> 방과 지금 배치를 저장할게요.
        </p>
        {error && <p role="alert" style={{ color: '#ff8a80' }}>{error}</p>}
        <button style={button} onClick={save} disabled={pending}>
          {pending ? '저장 중…' : '방 저장하고 초대 링크 만들기'}
        </button>
      </div>
    )
  } else {
    body = (
      <div>
        <InvitePanel apiUrl={API_URL} roomId={serverRoomId} accessToken={session.token} />
        <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 8, color: '#aaa', fontSize: 13 }}>
          {savedNow ? (
            <span>✅ 지금 배치가 저장됐어요</span>
          ) : (
            <>
              <span>배치를 바꿨다면 먼저 저장해야 친구 화면에 반영돼요</span>
              <button style={{ ...button, background: '#444', padding: '6px 10px' }} onClick={save} disabled={pending}>
                {pending ? '저장 중…' : '지금 배치 저장'}
              </button>
            </>
          )}
        </div>
        {error && <p role="alert" style={{ color: '#ff8a80' }}>{error}</p>}
      </div>
    )
  }

  return <Modal onClose={onClose}>{body}</Modal>
}
