import layoutSample from '@schema/fixtures/layout.sample.json'
import roomSample from '@schema/fixtures/room.sample.json'
import { useEffect, useMemo, useState } from 'react'
import { PolygonEditor } from './editor/PolygonEditor'
import { RoomEditor } from './editor/RoomEditor'
import { TemplatePicker } from './editor/TemplatePicker'
import { LayoutEditor } from './layout/LayoutEditor'
import { layoutFromRoom } from './layout/layoutFromRoom'
import { RecommendFlow } from './recommend/RecommendFlow'
import { RoomScene } from './scene/RoomScene'
import { OwnerPostits } from './social/OwnerPostits'
import { RoomFileViewer } from './viewer/RoomFileViewer'
import { roomPath } from './lib/route'
import { useSession } from './lib/session'
import { AccountButton } from './server/AccountButton'
import { InviteDialog } from './server/InviteDialog'
import { LoginForm } from './server/LoginForm'
import { Modal } from './server/Modal'
import { useServerRoom } from './server/useServerRoom'
import { useLayoutStore } from './store/layoutStore'
import type { FurnitureLayout, RoomData } from './types/schema'

const sampleRoom = roomSample as RoomData
const sampleLayout = layoutSample as unknown as FurnitureLayout

type Mode = 'open' | 'template' | 'editor' | 'recommend' | 'layout' | 'sample' | 'postit'

export default function App({ initialRoomId = null }: { initialRoomId?: string | null }) {
  const [mode, setMode] = useState<Mode>(initialRoomId ? 'layout' : 'open')
  // M1-4: 치수 편집기 모양 (직사각형 / 꼭짓점)
  const [shape, setShape] = useState<'rect' | 'poly'>('rect')
  // [가구 배치] 탭에서 편집할 방: [파일 열기]로 연 방, 아직 없으면 샘플 방
  const [localRoom, setCurrentRoom] = useState<RoomData | null>(null)
  // /rooms/:roomId (iOS 업로드 완료 링크): 서버에서 방 + 최신 배치안
  const serverRoom = useServerRoom(initialRoomId)
  const loaded = serverRoom.status === 'loaded' ? serverRoom : null
  const currentRoom = localRoom ?? loaded?.room ?? sampleRoom
  const currentLayout = useMemo(
    () =>
      currentRoom === sampleRoom
        ? sampleLayout
        : currentRoom === loaded?.room && loaded.layout
          ? loaded.layout
          : layoutFromRoom(currentRoom),
    [currentRoom, loaded],
  )
  // 지금 방이 서버에 저장돼 있으면 그 roomId (초대는 서버 방만 가능)
  const [saved, setSaved] = useState<{ room: RoomData; roomId: string } | null>(null)
  const serverRoomId =
    saved?.room === currentRoom ? saved.roomId : currentRoom === loaded?.room ? loaded.room.roomId : null
  const [dialog, setDialog] = useState<'invite' | 'login' | null>(null)
  // 편집 중인 배치가 이 방 것이면 그것을, 아니면 기본 배치안을 저장
  const layoutToSave = () => {
    const edited = useLayoutStore.getState().layout
    return edited && edited.roomId === currentRoom.roomId ? edited : currentLayout
  }
  const onSaved = (roomId: string) => {
    setSaved({ room: currentRoom, roomId })
    // 저장한 방은 /rooms/:id 주소로 다시 열 수 있다
    window.history.replaceState(null, '', roomPath(roomId))
  }
  // 편집기·템플릿에서 [가구 배치]를 누르면 그 방으로 배치 화면 열기
  const openInLayout = (room: RoomData) => {
    setCurrentRoom(room)
    setMode('layout')
  }
  const tab = (m: Mode, label: string) => (
    <button
      onClick={() => setMode(m)}
      style={{
        padding: '6px 12px', marginRight: 6, borderRadius: 6, border: '1px solid #555', cursor: 'pointer',
        background: mode === m ? '#2f6fed' : '#26272d', color: '#eee',
      }}
    >
      {label}
    </button>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100vw', height: '100vh' }}>
      <div style={{ padding: 8, background: '#101114' }}>
        {tab('open', '파일 열기')}
        {tab('template', '템플릿 (M1-3)')}
        {tab('editor', '치수로 만들기 (M1-2)')}
        {tab('recommend', 'AI 배치 (M2-1)')}
        {tab('layout', '가구 배치 (M4-2)')}
        {tab('sample', '샘플 방 보기')}
        {tab('postit', '포스트잇')}
        <span style={{ float: 'right', display: 'flex', gap: 6 }}>
          <button
            onClick={() => setDialog('invite')}
            style={{ padding: '6px 12px', borderRadius: 6, border: 'none', cursor: 'pointer', background: '#1f9d55', color: '#fff' }}
          >
            👥 친구 초대
          </button>
          <AccountButton onLogin={() => setDialog('login')} />
        </span>
      </div>
      {initialRoomId && serverRoom.status !== 'loaded' && !localRoom && (
        <ServerRoomNotice state={serverRoom.status} message={serverRoom.status === 'error' ? serverRoom.message : ''} />
      )}
      {dialog === 'invite' && (
        <InviteDialog
          room={currentRoom}
          serverRoomId={serverRoomId}
          getLayout={layoutToSave}
          onSaved={onSaved}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'login' && <LoginDialog onClose={() => setDialog(null)} />}
      <div style={{ flex: 1, minHeight: 0 }}>
        {mode === 'open' && <RoomFileViewer initialRoom={currentRoom === sampleRoom ? null : currentRoom} onRoomLoaded={setCurrentRoom} onEditFurniture={() => setMode('layout')} />}
        {mode === 'template' && <TemplatePicker onUseRoom={openInLayout} />}
        {mode === 'editor' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <div style={{ padding: '6px 8px', background: '#16171b' }}>
              {(['rect', 'poly'] as const).map((sh) => (
                <button
                  key={sh}
                  onClick={() => setShape(sh)}
                  style={{
                    padding: '4px 10px', marginRight: 6, borderRadius: 6, border: '1px solid #555', cursor: 'pointer', fontSize: 12,
                    background: shape === sh ? '#2f6fed' : '#26272d', color: '#eee',
                  }}
                >
                  {sh === 'rect' ? '직사각형 (가로·세로)' : 'ㄱ자·자유 모양 (꼭짓점)'}
                </button>
              ))}
            </div>
            <div style={{ flex: 1, minHeight: 0 }}>
              {shape === 'rect' ? <RoomEditor onUseRoom={openInLayout} /> : <PolygonEditor onUseRoom={openInLayout} />}
            </div>
          </div>
        )}
        {mode === 'recommend' && <RecommendFlow key={currentRoom.roomId} room={currentRoom} />}
        {mode === 'layout' && <LayoutEditor key={currentRoom.roomId} room={currentRoom} initialLayout={currentLayout} />}
        {mode === 'sample' && <RoomScene room={sampleRoom} />}
        {mode === 'postit' && <OwnerPostits room={currentRoom} layout={currentLayout} />}
      </div>
    </div>
  )
}

function LoginDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal onClose={onClose}>
      <LoginForm />
      <CloseOnLogin onClose={onClose} />
    </Modal>
  )
}

function CloseOnLogin({ onClose }: { onClose: () => void }) {
  const session = useSession()
  useEffect(() => {
    if (session) onClose()
  }, [session, onClose])
  return null
}

const NOTICE: Record<string, string> = {
  'no-api': 'API 서버 주소(VITE_API_URL)가 없어 이 방을 불러올 수 없어요. 지금은 샘플 방을 보여줘요.',
  loading: '방을 불러오는 중…',
  'not-found': '방을 찾을 수 없어요. 링크가 틀렸거나, 다른 계정(토큰)으로 올린 방이에요.',
}

function ServerRoomNotice({ state, message }: { state: string; message: string }) {
  if (state === 'need-login') {
    return (
      <div style={{ padding: 16, background: '#16171b', borderBottom: '1px solid #333' }}>
        <div style={{ maxWidth: 420 }}>
          <LoginForm message="iOS 앱에서 올린 방을 보려면, 앱과 같은 계정으로 로그인하세요." />
        </div>
      </div>
    )
  }
  return (
    <div role="status" style={{ padding: '8px 12px', background: state === 'loading' ? '#1c2a44' : '#4a2a1c', color: '#eee', fontSize: 13 }}>
      {state === 'error' ? `방을 불러오지 못했어요: ${message}` : NOTICE[state]}
    </div>
  )
}
