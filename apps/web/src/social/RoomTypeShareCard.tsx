import { useId, useState } from 'react'
import type { FurnitureLayout, RoomData } from '../types/schema'
import { InvitePanel } from './InvitePanel'
import type { CreatedInvite } from './inviteApi'
import { createRoomTypeSharePng } from './roomTypeShareImage'
import './roomTypeShareCard.css'

export interface RoomTypeShareCardProps {
  room: RoomData
  layout: FurnitureLayout
  roomType: { name: string; summary: string } | null | undefined
  apiUrl: string
  roomId: string
  accessToken: string
}

const categoryColors: Record<string, string> = {
  bed: '#7895c7', desk: '#bf9061', chair: '#d9aa56', storage: '#9385ba',
  shelf: '#aa8d6e', table: '#c6845c', wardrobe: '#8b7867', sofa: '#c97986',
  lamp: '#d2c27a', decor: '#7fa595', etc: '#999da8',
}

function RoomTopViewThumbnail({ room, layout }: { room: RoomData; layout: FurnitureLayout }) {
  const xs = room.floorPolygon.map((point) => point.x)
  const zs = room.floorPolygon.map((point) => point.z)
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minZ = Math.min(...zs), maxZ = Math.max(...zs)
  const padding = Math.max(maxX - minX, maxZ - minZ) * 0.08
  const viewBox = `${minX - padding} ${minZ - padding} ${maxX - minX + padding * 2} ${maxZ - minZ + padding * 2}`

  return (
    <svg className="room-type-share__thumbnail" viewBox={viewBox} role="img" aria-label={`${room.name} 탑뷰 가구 배치`}>
      <polygon points={room.floorPolygon.map((point) => `${point.x},${point.z}`).join(' ')} />
      {layout.placements.map((placement) => {
        const turned = placement.rotationDeg % 180 !== 0
        const width = turned ? placement.dimensions.depth : placement.dimensions.width
        const depth = turned ? placement.dimensions.width : placement.dimensions.depth
        return (
          <rect
            key={placement.instanceId}
            x={placement.position.x - width / 2}
            y={placement.position.z - depth / 2}
            width={width}
            height={depth}
            fill={categoryColors[placement.category] ?? '#9699a2'}
          />
        )
      })}
    </svg>
  )
}

function downloadPng(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** M2-6: 방 유형과 탑뷰를 PNG 카드로 만들고, 친구 초대 링크·QR 공유로 이어 준다. */
export function RoomTypeShareCard({ room, layout, roomType, apiUrl, roomId, accessToken }: RoomTypeShareCardProps) {
  const id = useId()
  const [inviteOpen, setInviteOpen] = useState(false)
  const [invite, setInvite] = useState<CreatedInvite>()
  const [sharing, setSharing] = useState(false)
  const [shareMessage, setShareMessage] = useState('')
  if (!roomType?.name || !roomType.summary) return null
  const validRoomType = roomType as { name: string; summary: string }

  async function shareCard() {
    if (!invite || sharing) return
    setSharing(true)
    setShareMessage('')
    try {
      const blob = await createRoomTypeSharePng({
        room,
        layout,
        roomType: validRoomType,
        inviteUrl: invite.url,
        qrPngUrl: invite.qrPngUrl,
      })
      const file = new File([blob], 'zipchak-room-type.png', { type: 'image/png' })
      const shareData = { files: [file], title: validRoomType.name, text: `${room.name} · ${validRoomType.name}\n${invite.url}` }
      if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share(shareData)
          setShareMessage('공유 창을 열었어요.')
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return
          downloadPng(file)
          setShareMessage('공유를 열 수 없어 PNG 카드를 다운로드했어요.')
        }
      } else {
        downloadPng(file)
        setShareMessage('PNG 카드를 다운로드했어요.')
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setShareMessage('카드를 만들지 못했어요. 초대 링크와 QR을 다시 발급해 주세요.')
    } finally {
      setSharing(false)
    }
  }

  return (
    <section className="room-type-share" aria-labelledby={`${id}-title`}>
      <div className="room-type-share__eyebrow">MY ROOM TYPE</div>
      <div className="room-type-share__content">
        <div className="room-type-share__mark" aria-hidden="true">✦</div>
        <div className="room-type-share__copy">
          <p className="room-type-share__room">{room.name}</p>
          <h2 id={`${id}-title`}>{validRoomType.name}</h2>
          <p className="room-type-share__summary">{validRoomType.summary}</p>
        </div>
      </div>
      <RoomTopViewThumbnail room={room} layout={layout} />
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
          <InvitePanel apiUrl={apiUrl} roomId={roomId} accessToken={accessToken} onInviteCreated={setInvite} />
          {invite && (
            <button className="room-type-share__share" type="button" onClick={() => void shareCard()} disabled={sharing}>
              {sharing ? '공유 카드 만드는 중…' : '이미지로 공유하기'}
            </button>
          )}
          {shareMessage && <p className="room-type-share__status" role="status">{shareMessage}</p>}
        </div>
      )}
    </section>
  )
}
