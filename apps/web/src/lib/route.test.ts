import { describe, expect, it } from 'vitest'
import { parseRoute, roomPath } from './route'

describe('parseRoute', () => {
  it('/v/:inviteToken → 게스트 (토큰 해석은 C의 GuestLinkPage가 한다)', () => {
    expect(parseRoute('/v/inv_abc123')).toEqual({ kind: 'guest' })
    expect(parseRoute('/v/demo')).toEqual({ kind: 'guest' })
    expect(parseRoute('/v')).toEqual({ kind: 'guest' })
  })

  it('/rooms/:roomId → 방 열기 (끝 / 허용)', () => {
    expect(parseRoute('/rooms/room_01HXYZ')).toEqual({ kind: 'room', roomId: 'room_01HXYZ' })
    expect(parseRoute('/rooms/room_01HXYZ/')).toEqual({ kind: 'room', roomId: 'room_01HXYZ' })
  })

  it('room_ 로 시작하지 않거나 이상한 경로는 일반 앱', () => {
    expect(parseRoute('/rooms/abc')).toEqual({ kind: 'app' })
    expect(parseRoute('/rooms/room_1/layouts')).toEqual({ kind: 'app' })
    expect(parseRoute('/rooms/%E0%A4%A')).toEqual({ kind: 'app' })
    expect(parseRoute('/')).toEqual({ kind: 'app' })
    expect(parseRoute('/video')).toEqual({ kind: 'app' })
  })

  it('roomPath는 parseRoute와 왕복', () => {
    expect(parseRoute(roomPath('room_01AB'))).toEqual({ kind: 'room', roomId: 'room_01AB' })
  })
})
