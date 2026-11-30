import layoutSample from '@schema/fixtures/layout.sample.json'
import roomSample from '@schema/fixtures/room.sample.json'
import { useMemo, useState } from 'react'
import { PolygonEditor } from './editor/PolygonEditor'
import { RoomEditor } from './editor/RoomEditor'
import { TemplatePicker } from './editor/TemplatePicker'
import { LayoutEditor } from './layout/LayoutEditor'
import { layoutFromRoom } from './layout/layoutFromRoom'
import { RecommendFlow } from './recommend/RecommendFlow'
import { RoomScene } from './scene/RoomScene'
import { OwnerPostits } from './social/OwnerPostits'
import { RoomFileViewer } from './viewer/RoomFileViewer'
import type { FurnitureLayout, RoomData } from './types/schema'

const sampleRoom = roomSample as RoomData
const sampleLayout = layoutSample as unknown as FurnitureLayout

type Mode = 'open' | 'template' | 'editor' | 'recommend' | 'layout' | 'sample' | 'postit'

export default function App() {
  const [mode, setMode] = useState<Mode>('open')
  // M1-4: 치수 편집기 모양 (직사각형 / 꼭짓점)
  const [shape, setShape] = useState<'rect' | 'poly'>('rect')
  // [가구 배치] 탭에서 편집할 방: [파일 열기]로 연 방, 아직 없으면 샘플 방
  const [currentRoom, setCurrentRoom] = useState<RoomData>(sampleRoom)
  const currentLayout = useMemo(
    () => (currentRoom === sampleRoom ? sampleLayout : layoutFromRoom(currentRoom)),
    [currentRoom],
  )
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
      </div>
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
