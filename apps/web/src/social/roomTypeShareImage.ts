import type { FurnitureLayout, RoomData } from '../types/schema'

const WIDTH = 1080
const HEIGHT = 1350

const categoryColors: Record<string, string> = {
  bed: '#7895c7', desk: '#bf9061', chair: '#d9aa56', storage: '#9385ba',
  shelf: '#aa8d6e', table: '#c6845c', wardrobe: '#8b7867', sofa: '#c97986',
  lamp: '#d2c27a', decor: '#7fa595', etc: '#999da8',
}

type ShareImageInput = {
  room: RoomData
  layout: FurnitureLayout
  roomType: { name: string; summary: string }
  inviteUrl: string
  qrPngUrl: string
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, width, height, radius)
}

function drawWrappedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines: number) {
  const words = [...text]
  let line = ''
  let lineNumber = 0
  for (const character of words) {
    const next = line + character
    if (line && ctx.measureText(next).width > maxWidth) {
      if (lineNumber === maxLines - 1) {
        while (line && ctx.measureText(`${line}…`).width > maxWidth) line = line.slice(0, -1)
        ctx.fillText(`${line}…`, x, y + lineNumber * lineHeight)
        return maxLines
      }
      ctx.fillText(line, x, y + lineNumber * lineHeight)
      line = character
      lineNumber += 1
    } else {
      line = next
    }
  }
  if (line) ctx.fillText(line, x, y + lineNumber * lineHeight)
  return lineNumber + (line ? 1 : 0)
}

function drawTopView(ctx: CanvasRenderingContext2D, room: RoomData, layout: FurnitureLayout) {
  const points = room.floorPolygon
  const minX = Math.min(...points.map((point) => point.x))
  const maxX = Math.max(...points.map((point) => point.x))
  const minZ = Math.min(...points.map((point) => point.z))
  const maxZ = Math.max(...points.map((point) => point.z))
  const width = Math.max(1, maxX - minX)
  const depth = Math.max(1, maxZ - minZ)
  const area = { x: 110, y: 638, width: 860, height: 300 }
  const scale = Math.min(area.width / width, area.height / depth)
  const offsetX = area.x + (area.width - width * scale) / 2 - minX * scale
  const offsetY = area.y + (area.height - depth * scale) / 2 - minZ * scale
  const px = (x: number) => offsetX + x * scale
  const py = (z: number) => offsetY + z * scale

  ctx.save()
  ctx.beginPath()
  points.forEach((point, index) => {
    if (index === 0) ctx.moveTo(px(point.x), py(point.z))
    else ctx.lineTo(px(point.x), py(point.z))
  })
  ctx.closePath()
  ctx.fillStyle = '#d6d0c3'
  ctx.fill()
  ctx.strokeStyle = '#f4f1e9'
  ctx.lineWidth = 8
  ctx.stroke()

  for (const placement of layout.placements) {
    const turned = placement.rotationDeg % 180 !== 0
    const itemWidth = turned ? placement.dimensions.depth : placement.dimensions.width
    const itemDepth = turned ? placement.dimensions.width : placement.dimensions.depth
    const x = px(placement.position.x - itemWidth / 2)
    const y = py(placement.position.z - itemDepth / 2)
    const itemW = itemWidth * scale
    const itemD = itemDepth * scale
    ctx.fillStyle = categoryColors[placement.category] ?? '#9699a2'
    ctx.fillRect(x, y, itemW, itemD)
    ctx.strokeStyle = 'rgba(27, 29, 35, .55)'
    ctx.lineWidth = 3
    ctx.strokeRect(x, y, itemW, itemD)
  }
  ctx.restore()
}

async function loadQrImage(src: string) {
  const image = new Image()
  if (!src.startsWith('data:')) image.crossOrigin = 'anonymous'
  image.src = src
  await image.decode()
  return image
}

export async function createRoomTypeSharePng({ room, layout, roomType, inviteUrl, qrPngUrl }: ShareImageInput): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('공유 카드를 만들 수 없어요.')
  const qr = await loadQrImage(qrPngUrl)

  const background = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT)
  background.addColorStop(0, '#20232b')
  background.addColorStop(1, '#101114')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  ctx.fillStyle = '#a9c3ff'
  ctx.font = '700 25px system-ui, "Malgun Gothic", sans-serif'
  ctx.letterSpacing = '5px'
  ctx.fillText('ZIPCHAK  ·  MY ROOM TYPE', 64, 90)
  ctx.letterSpacing = '0px'

  ctx.fillStyle = '#adb3c2'
  ctx.font = '500 31px system-ui, "Malgun Gothic", sans-serif'
  drawWrappedText(ctx, room.name, 64, 160, 930, 42, 1)

  ctx.fillStyle = '#f3f4f7'
  ctx.font = '700 68px system-ui, "Malgun Gothic", sans-serif'
  const titleLines = drawWrappedText(ctx, roomType.name, 64, 258, 950, 82, 2)

  ctx.fillStyle = '#d0d3dc'
  ctx.font = '400 32px system-ui, "Malgun Gothic", sans-serif'
  drawWrappedText(ctx, roomType.summary, 64, 285 + titleLines * 82, 930, 48, 3)

  roundedRect(ctx, 48, 550, 984, 430, 28)
  ctx.fillStyle = 'rgba(255, 255, 255, .055)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 255, 255, .12)'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.fillStyle = '#adb3c2'
  ctx.font = '600 23px system-ui, "Malgun Gothic", sans-serif'
  ctx.fillText('나의 방 탑뷰', 80, 600)
  drawTopView(ctx, room, layout)

  roundedRect(ctx, 64, 1030, 198, 198, 20)
  ctx.fillStyle = '#fff'
  ctx.fill()
  ctx.drawImage(qr, 78, 1044, 170, 170)

  ctx.fillStyle = '#f3f4f7'
  ctx.font = '700 34px system-ui, "Malgun Gothic", sans-serif'
  ctx.fillText('친구와 방을 둘러보세요', 300, 1083)
  ctx.fillStyle = '#adb3c2'
  ctx.font = '400 25px system-ui, "Malgun Gothic", sans-serif'
  ctx.fillText('QR 코드를 스캔해 초대 링크를 열 수 있어요.', 300, 1130)
  drawWrappedText(ctx, inviteUrl, 300, 1180, 690, 34, 2)

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('PNG 이미지를 만들지 못했어요.')), 'image/png')
  })
}
