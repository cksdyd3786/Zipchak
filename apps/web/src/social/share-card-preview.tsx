import { createRoot } from 'react-dom/client'
import layoutSample from '@schema/fixtures/layout.sample.json'
import roomSample from '@schema/fixtures/room.sample.json'
import type { FurnitureLayout, RoomData } from '../types/schema'
import { RoomTypeShareCard } from './RoomTypeShareCard'

function ShareCardPreview() {
  const room = roomSample as RoomData
  const layout = layoutSample as unknown as FurnitureLayout
  return (
    <main style={{ minHeight: '100vh', padding: 24, background: '#101114', color: '#eee', fontFamily: 'system-ui, "Malgun Gothic", sans-serif' }}>
      <h1 style={{ maxWidth: 448, margin: '0 auto 16px', fontSize: 22 }}>방 유형 공유 카드 미리보기</h1>
      <p style={{ maxWidth: 448, margin: '0 auto 20px', color: '#aeb3bf', fontSize: 14 }}>
        샘플 방의 탑뷰와 카드 배치를 확인하는 화면이에요. 초대 링크와 QR 발급은 서버에 저장된 실제 방 정보가 있어야 테스트할 수 있어요.
      </p>
      <div style={{ maxWidth: 448, margin: '0 auto' }}>
        <RoomTypeShareCard
          room={room}
          layout={layout}
          roomType={{ name: '차분한 집중형', summary: '필요한 것만 가까이 두고, 여유로운 동선으로 완성한 나만의 공간이에요.' }}
          apiUrl={import.meta.env.VITE_API_URL ?? 'http://localhost:4000'}
          roomId={room.roomId}
          accessToken="demo"
        />
      </div>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<ShareCardPreview />)
