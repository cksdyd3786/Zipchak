import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { parseRoute } from './lib/route'
import GuestPreview from './social/GuestPage'

// 주소별 화면: /v/:inviteToken → 게스트 화면(C), /rooms/:roomId → 그 방을 서버에서 열기, 그 밖 → 일반 앱
const route = parseRoute(window.location.pathname)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {route.kind === 'guest' ? <GuestPreview /> : <App initialRoomId={route.kind === 'room' ? route.roomId : null} />}
  </StrictMode>,
)
