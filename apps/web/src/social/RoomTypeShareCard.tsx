import { useId, useState } from 'react'
import { InvitePanel } from './InvitePanel'
import './roomTypeShareCard.css'

export interface RoomTypeShareCardProps {
  roomName: string
  roomType: { name: string; summary: string } | null | undefined
  apiUrl: string
  roomId: string
  accessToken: string
}

/** M2-6: 추천된 방 유형을 카드로 보여주고, 카드에서 친구 초대로 이어 준다. */
export function RoomTypeShareCard({ roomName, roomType, apiUrl, roomId, accessToken }: RoomTypeShareCardProps) {
  const id = useId()
  const [inviteOpen, setInviteOpen] = useState(false)

  if (!roomType?.name || !roomType.summary) return null

  return (
    <section className="room-type-share" aria-labelledby={`${id}-title`}>
      <div className="room-type-share__eyebrow">MY ROOM TYPE</div>
      <div className="room-type-share__content">
        <div className="room-type-share__mark" aria-hidden="true">✦</div>
        <div className="room-type-share__copy">
          <p className="room-type-share__room">{roomName}</p>
          <h2 id={`${id}-title`}>{roomType.name}</h2>
          <p className="room-type-share__summary">{roomType.summary}</p>
        </div>
      </div>
      <button
        className="room-type-share__action"
        type="button"
        aria-expanded={inviteOpen}
        aria-controls={inviteOpen ? `${id}-invite` : undefined}
        onClick={() => setInviteOpen((open) => !open)}
      >
        {inviteOpen ? '초대 닫기' : '친구 초대하기'}
        <span aria-hidden="true">{inviteOpen ? '−' : '↗'}</span>
      </button>
      {inviteOpen && (
        <div className="room-type-share__invite" id={`${id}-invite`}>
          <InvitePanel apiUrl={apiUrl} roomId={roomId} accessToken={accessToken} />
        </div>
      )}
    </section>
  )
}
