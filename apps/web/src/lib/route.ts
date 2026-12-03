// 주소(pathname) → 어떤 화면을 띄울지. react-router 없이 이 세 경로만 다룬다.
//   /v/:inviteToken  → 게스트 화면 (C의 social/GuestPage)
//   /rooms/:roomId   → iOS 업로드 완료 링크 등: 서버에서 방을 불러와 앱에서 열기
//   그 밖            → 일반 앱
export type Route =
  | { kind: 'guest' }
  | { kind: 'room'; roomId: string }
  | { kind: 'app' }

export function parseRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (/^\/v(\/|$)/.test(path)) return { kind: 'guest' }
  const m = /^\/rooms\/([^/]+)$/.exec(path)
  if (m) {
    try {
      const roomId = decodeURIComponent(m[1])
      if (/^room_[A-Za-z0-9_-]+$/.test(roomId)) return { kind: 'room', roomId }
    } catch {
      /* 잘못된 % 인코딩 → 일반 앱 */
    }
  }
  return { kind: 'app' }
}

export const roomPath = (roomId: string) => `/rooms/${encodeURIComponent(roomId)}`
