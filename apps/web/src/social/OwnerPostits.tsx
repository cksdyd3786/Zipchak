import { useRef, useState, type FormEvent } from 'react'
import type { FurnitureLayout, RoomData } from '../types/schema'
import { InvitePanel } from './InvitePanel'
import { PostitRoom } from './PostitLayer'
import { socialApiUrl } from './postitApi'

type RoomSummary = Pick<RoomData, 'roomId' | 'name'>
type SavedRoom = { room: RoomData; layouts: FurnitureLayout[] }

function ownerRequest<T>(path: string, token: string, body?: object): Promise<T> {
  return fetch(socialApiUrl + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (response) => {
    if (!response.ok) throw new Error(`Room request failed: ${response.status}`)
    return response.json() as Promise<T>
  })
}

async function loadRoom(roomId: string, token: string): Promise<SavedRoom> {
  const path = `/rooms/${encodeURIComponent(roomId)}`
  const [room, layouts] = await Promise.all([
    ownerRequest<RoomData>(path, token),
    ownerRequest<FurnitureLayout[]>(path + '/layouts', token),
  ])
  return { room, layouts }
}

export function OwnerPostits({ room, layout }: { room: RoomData; layout: FurnitureLayout }) {
  const [token, setToken] = useState('')
  const [session, setSession] = useState<{ token: string; rooms: RoomSummary[] }>()
  const [saved, setSaved] = useState<SavedRoom>()
  const [selected, setSelected] = useState<FurnitureLayout>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)

  async function run(message: string, action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try { await action() }
    catch { setError(message) }
    finally {
      pending.current = false
      setBusy(false)
    }
  }

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const accessToken = token.trim()
    if (!accessToken) return
    void run('서버에 연결하지 못했어요. 서버 주소와 토큰을 확인해 주세요.', async () => {
      const rooms = await ownerRequest<RoomSummary[]>('/rooms', accessToken)
      setSession({ token: accessToken, rooms })
      setSaved(undefined)
      setSelected(undefined)
      setToken('')
    })
  }

  function saveRoom() {
    if (!session) return
    void run('현재 방과 배치안을 서버에 저장하지 못했어요.', async () => {
      // 방 생성 뒤 배치 저장만 실패해도 서버 방 목록에서 해당 방을 다시 열 수 있다.
      const serverRoom = await ownerRequest<RoomData>('/rooms', session.token, room)
      setSession({ ...session, rooms: [serverRoom, ...session.rooms] })
      setSaved({ room: serverRoom, layouts: [] })
      setSelected(undefined)
      await saveLayout(serverRoom)
    })
  }

  async function saveLayout(serverRoom: RoomData) {
    if (!session) return
    const created = await ownerRequest<FurnitureLayout>(`/rooms/${encodeURIComponent(serverRoom.roomId)}/layouts`, session.token, {
      schemaVersion: layout.schemaVersion, kind: 'user_saved', title: layout.title, placements: layout.placements,
    })
    setSaved({ room: serverRoom, layouts: [created] })
    setSelected(created)
  }

  function openRoom(roomId: string) {
    if (!session) return
    if (!roomId) {
      setSaved(undefined)
      setSelected(undefined)
      return
    }
    void run('저장된 방을 불러오지 못했어요.', async () => {
      const next = await loadRoom(roomId, session.token)
      setSaved(next)
      setSelected(next.layouts[0])
    })
  }

  const latestLayout = saved?.layouts.reduce<FurnitureLayout | undefined>((latest, item) =>
    !latest || String(item.createdAt) > String(latest.createdAt) ? item : latest, undefined)

  return (
    <div className="postit-owner">
      <div className="postit-owner__tools">
        {!session ? (
          <form onSubmit={connect}>
            <label>방 주인 접속 토큰 <input type="password" value={token} onChange={(event) => setToken(event.target.value)} /></label>
            <button type="submit" disabled={busy || !token.trim()}>서버 연결</button>
          </form>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={saveRoom}>현재 방 새로 저장</button>
            <label>저장된 방 <select value={saved?.room.roomId ?? ''} disabled={busy} onChange={(event) => openRoom(event.target.value)}>
              <option value="">방 선택</option>
              {session.rooms.map((item) => <option key={item.roomId} value={item.roomId}>{item.name}</option>)}
            </select></label>
            {saved && saved.layouts.length > 0 && (
              <label>배치안 <select value={selected?.layoutId ?? ''} disabled={busy} onChange={(event) => setSelected(saved.layouts.find((item) => item.layoutId === event.target.value))}>
                {saved.layouts.map((item) => <option key={item.layoutId} value={item.layoutId}>{item.title}</option>)}
              </select></label>
            )}
            {saved && saved.layouts.length === 0 && (
              <button type="button" disabled={busy} onClick={() => void run('배치안을 저장하지 못했어요.', () => saveLayout(saved.room))}>현재 배치 저장</button>
            )}
            {saved && <button type="button" disabled={busy} onClick={() => openRoom(saved.room.roomId)}>새로 불러오기</button>}
            {saved && selected?.layoutId === latestLayout?.layoutId && selected && (
              <details key={saved.room.roomId}>
                <summary>친구 초대</summary>
                <InvitePanel apiUrl={socialApiUrl} roomId={saved.room.roomId} accessToken={session.token} />
              </details>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      {session && saved && selected ? (
        <PostitRoom key={selected.layoutId + ':' + selected.version} room={saved.room} layout={selected} session={{ role: 'owner', apiUrl: socialApiUrl, accessToken: session.token }} />
      ) : <PostitRoom room={room} layout={layout} />}
    </div>
  )
}
