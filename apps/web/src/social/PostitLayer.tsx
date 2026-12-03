import { VisitPresence, type VisitConnection, type VisitPostits } from './VisitPresence'
import { Html } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { CanvasTexture, DoubleSide, Quaternion, SRGBColorSpace, Vector3, type MeshBasicMaterial } from 'three'
import { degToRad, mmToM, mToMm } from '../lib/units'
import { Furniture } from '../scene/Furniture'
import { RoomScene } from '../scene/RoomScene'
import type { FurnitureLayout, RoomData } from '../types/schema'
import { toPostitAnchor } from './postitAnchor'
import { applyPostitReview, createPostit, loadSavedPostits, PostitApiError, reviewPostit, type PlacementProposal, type PostitAnchor, type PostitColor, type PostitSession, type ProposalReview, type SavedPostit } from './postitApi'
import './postitLayer.css'

const noteLabels = { guestbook: '방명록', proposal: '배치 제안' } as const
type NoteType = keyof typeof noteLabels

type FloorPosition = { x: number; z: number }
type RoomNote = {
  id: number | string
  type: NoteType
  anchor: PostitAnchor
  text: string
  color: PostitColor
  proposal?: PlacementProposal
  resolved?: boolean
}

type StoredRoomNote = Omit<RoomNote, 'id' | 'type' | 'color'> & { id: number; type?: NoteType; color?: PostitColor }

const noteLimit = 140
const noteColors: Record<PostitColor, { label: string; paper: string }> = {
  yellow: { label: '노랑', paper: '#ffe380' },
  pink: { label: '분홍', paper: '#f9bfd2' },
  blue: { label: '파랑', paper: '#b9dcfa' },
  green: { label: '초록', paper: '#c9e6a8' },
  purple: { label: '보라', paper: '#dfcdf6' },
}

function normalizeNoteColor(color: unknown): PostitColor {
  return typeof color === 'string' && Object.hasOwn(noteColors, color) ? color as PostitColor : 'yellow'
}


function isVector(value: unknown): value is { x: number; y: number; z: number } {
  if (!value || typeof value !== 'object') return false
  const vector = value as Record<string, unknown>
  return ['x', 'y', 'z'].every((axis) => typeof vector[axis] === 'number' && Number.isFinite(vector[axis]))
}

function isRoomNote(value: unknown): value is StoredRoomNote {
  if (!value || typeof value !== 'object') return false
  const note = value as Partial<RoomNote>
  const anchor = note.anchor
  if (!Number.isSafeInteger(note.id) || typeof note.text !== 'string' || !note.text.trim()) return false
  if (!anchor || !isVector(anchor.point) || !isVector(anchor.normal)) return false
  if (note.type !== undefined && note.type !== 'guestbook' && note.type !== 'proposal') return false
  if (note.type === 'proposal' && anchor.targetType !== 'furniture') return false
  const proposal = note.proposal
  if (proposal !== undefined && (
    !proposal || note.type !== 'proposal'
    || proposal.furnitureInstanceId !== anchor.furnitureInstanceId
    || !Number.isSafeInteger(proposal.suggestedPosition?.x)
    || !Number.isSafeInteger(proposal.suggestedPosition?.z)
    || ![0, 90, 180, 270].includes(proposal.suggestedRotationDeg)
  )) return false

  return (anchor.targetType === 'wall' && typeof anchor.targetId === 'string' && anchor.furnitureInstanceId === null)
    || (anchor.targetType === 'furniture' && typeof anchor.furnitureInstanceId === 'string' && anchor.targetId === null)
}

function readNotes(storageKey: string): RoomNote[] {
  try {
    const stored = window.localStorage.getItem(storageKey)
    if (!stored) return []
    const parsed: unknown = JSON.parse(stored)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isRoomNote).map((note) => ({ ...note, type: note.type ?? 'guestbook', color: normalizeNoteColor(note.color) }))
  } catch {
    return []
  }
}

function fromSavedPostit(note: SavedPostit): RoomNote {
  return { id: note.postitId, type: note.type, text: note.text, color: normalizeNoteColor(note.color), anchor: note.anchor, resolved: note.resolved, proposal: note.resolved ? undefined : note.proposal ?? undefined }
}

type SurfaceProps = {
  type: 'wall' | 'furniture'
  id: string
  position?: [number, number, number]
  rotationY?: number
  children: ReactNode
  onAnchor?: (anchor: PostitAnchor) => void
}

export function PostitLayer({ type, id, position, rotationY, children, onAnchor }: SurfaceProps) {
  function reportClick(event: ThreeEvent<MouseEvent>) {
    if (!event.face || event.delta > 4) return
    event.stopPropagation()

    const target = type === 'wall'
      ? { type, id }
      : { type, id, frame: event.eventObject }

    const anchor = toPostitAnchor(event.object, event.point, event.face.normal, target)
    if (onAnchor) onAnchor(anchor)
    else console.log('postit anchor', anchor)
  }

  return (
    <group position={position} rotation-y={rotationY} onClick={reportClick}>
      {children}
    </group>
  )
}

type PreviewControls = {
  previewing?: boolean
  onTogglePreview?: () => void
}

function PostitPaperMaterial({ text, paperColor }: { text?: string; paperColor: string }) {
  const materialRef = useRef<MeshBasicMaterial>(null)

  useEffect(() => {
    const material = materialRef.current
    if (!material) return
    material.color.set(paperColor)
    if (!text) return

    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 256
    const context = canvas.getContext('2d')
    if (!context) return

    context.fillStyle = paperColor
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#392e15'
    context.font = '600 31px "Malgun Gothic", "Apple SD Gothic Neo", sans-serif'
    context.textBaseline = 'top'

    const maxWidth = 208
    const maxLines = 4
    const lines: string[] = []
    let line = ''
    let truncated = false
    for (const character of text) {
      if (character === '\n' || context.measureText(line + character).width > maxWidth) {
        lines.push(line.trimEnd())
        if (lines.length === maxLines) {
          truncated = true
          break
        }
        line = character === '\n' ? '' : character.trimStart()
      } else {
        line += character
      }
    }
    if (!truncated) lines.push(line)

    if (truncated) {
      const last = Array.from(lines[maxLines - 1])
      while (last.length && context.measureText(last.join('') + '…').width > maxWidth) last.pop()
      lines[maxLines - 1] = last.join('').trimEnd() + '…'
    }
    lines.forEach((textLine, index) => context.fillText(textLine, 24, 24 + index * 46))

    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    material.color.set('#ffffff')
    material.map = texture
    material.needsUpdate = true

    return () => {
      material.map = null
      material.color.set(paperColor)
      material.needsUpdate = true
      texture.dispose()
    }
  }, [text, paperColor])

  return <meshBasicMaterial ref={materialRef} side={DoubleSide} />
}

function PostitMarker({ anchor, text, type, color = 'yellow', portal, previewing, onTogglePreview }: PreviewControls & {
  anchor: PostitAnchor
  text?: string
  type?: NoteType
  color?: PostitColor
  portal?: RefObject<HTMLDivElement | null>
}) {
  const [hovered, setHovered] = useState(false)
  const [pinned, setPinned] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const contentId = useId()
  const paperColor = noteColors[color].paper
  const saved = text !== undefined && type !== undefined
  const expanded = hovered || pinned
  const normal = new Vector3(anchor.normal.x, anchor.normal.y, anchor.normal.z).normalize()
  const { x, y, z } = anchor.point
  const position = new Vector3(mmToM(x), mmToM(y), mmToM(z)).addScaledVector(normal, 0.006)
  const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), normal)

  useEffect(() => () => clearTimeout(leaveTimer.current), [])

  function showHover() {
    clearTimeout(leaveTimer.current)
    setHovered(true)
  }

  function hideHover() {
    clearTimeout(leaveTimer.current)
    leaveTimer.current = setTimeout(() => setHovered(false), 160)
  }

  function close() {
    clearTimeout(leaveTimer.current)
    setHovered(false)
    setPinned(false)
    if (previewing) onTogglePreview?.()
    trigger.current?.focus()
  }

  return (
    <>
      <mesh
        position={position}
        quaternion={rotation}
        raycast={saved ? undefined : () => null}
        onPointerOver={saved ? (event) => {
          event.stopPropagation()
          if (event.pointerType === 'mouse') showHover()
        } : undefined}
        onPointerMove={saved ? (event) => {
          if (event.pointerType !== 'touch') {
            event.stopPropagation()
            showHover()
          }
        } : undefined}
        onPointerOut={saved ? hideHover : undefined}
        onClick={saved ? (event) => {
          event.stopPropagation()
          if (event.delta <= 4) setPinned(true)
        } : undefined}
      >
        <planeGeometry args={[0.22, 0.22]} />
        <PostitPaperMaterial text={text} paperColor={paperColor} />
      </mesh>
      {saved && (
        // Html accepts a null portal ref at runtime, despite its declaration.
        <Html
          position={position.clone().addScaledVector(normal, 0.006)}
          center
          portal={portal as RefObject<HTMLElement> | undefined}
          zIndexRange={[16777300, 16777290]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            className="postit-popover"
            onPointerEnter={(event) => { if (event.pointerType === 'mouse') showHover() }}
            onPointerLeave={hideHover}
            onPointerDown={(event) => event.stopPropagation()}
            onPointerUp={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => { if (event.key === 'Escape' && expanded) close() }}
          >
            <button
              ref={trigger}
              type="button"
              aria-label={`${noteLabels[type]} 포스트잇 열기`}
              aria-expanded={expanded}
              aria-controls={expanded ? contentId : undefined}
              onClick={() => setPinned(true)}
              onPointerEnter={(event) => { if (event.pointerType === 'mouse') showHover() }}
              className="postit-popover__trigger"
            />
              {expanded && (
                <div className="postit-popover__offset">
                  <div id={contentId} className="postit-popover__note" style={{ backgroundColor: paperColor }}>
                    <div className="postit-popover__header">
                      <strong>{noteLabels[type]}</strong>
                      <button
                        type="button"
                        aria-label="포스트잇 닫기"
                        onClick={close}
                        className="postit-popover__close"
                      >
                        ×
                      </button>
                    </div>
                    <div className="postit-popover__text">{text}</div>
                    {onTogglePreview && (
                      <button
                        type="button"
                        aria-pressed={previewing}
                        onClick={() => {
                          setPinned(true)
                          onTogglePreview()
                        }}
                        className="postit-popover__preview"
                      >
                        {previewing ? '미리보기 끄기' : '배치 미리보기'}
                      </button>
                    )}
                  </div>
                </div>
              )}
          </div>
        </Html>
      )}
    </>
  )
}

function canPlaceFurniture(
  room: RoomData,
  item: { dimensions: { width: number; depth: number } },
  target: FloorPosition,
  rotation: number,
) {
  const turned = rotation % 180 !== 0
  const halfWidth = (turned ? item.dimensions.depth : item.dimensions.width) / 2
  const halfDepth = (turned ? item.dimensions.width : item.dimensions.depth) / 2

  function crossesFootprint(start: FloorPosition, end: FloorPosition) {
    let entry = 0
    let exit = 1
    for (const [from, to, center, halfSize] of [
      [start.x, end.x, target.x, halfWidth],
      [start.z, end.z, target.z, halfDepth],
    ]) {
      const min = center - halfSize + 0.001
      const max = center + halfSize - 0.001
      const distance = to - from
      if (distance === 0) {
        if (from <= min || from >= max) return false
        continue
      }
      const first = (min - from) / distance
      const last = (max - from) / distance
      entry = Math.max(entry, Math.min(first, last))
      exit = Math.min(exit, Math.max(first, last))
      if (entry >= exit) return false
    }
    return true
  }

  const polygon = room.floorPolygon
  let inside = false
  for (let i = 0; i < polygon.length; i++) {
    const start = polygon[i]
    const end = polygon[(i + 1) % polygon.length]
    if (crossesFootprint(start, end)) return false
    if ((start.z > target.z) !== (end.z > target.z)) {
      const edgeX = start.x + (target.z - start.z) * (end.x - start.x) / (end.z - start.z)
      if (target.x < edgeX) inside = !inside
    }
  }
  return inside && !room.walls.some((wall) => crossesFootprint(wall.start, wall.end))
}

type PostitRoomProps = { room: RoomData; layout?: FurnitureLayout | null; session?: PostitSession; visit?: VisitConnection }

export function PostitRoom({ room, layout, session, visit }: PostitRoomProps) {
  const storageKey = `zipchak:room-postits:v1:${JSON.stringify([room.roomId, layout?.layoutId ?? null])}`
  const mode = session?.role === 'guest' ? session.permission : session?.role ?? 'local'
  return <RoomPostits key={`${storageKey}:${mode}`} room={room} layout={layout} storageKey={storageKey} session={session} visit={visit} />
}

function RoomPostits({ room, layout: initialLayout, storageKey, session, visit }: PostitRoomProps & { storageKey: string }) {
  const [anchor, setAnchor] = useState<PostitAnchor>()
  const [text, setText] = useState('')
  const [noteType, setNoteType] = useState<NoteType>('guestbook')
  const [noteColor, setNoteColor] = useState<PostitColor>('yellow')
  const [destination, setDestination] = useState<FloorPosition>()
  const [hoverDestination, setHoverDestination] = useState<FloorPosition>()
  const [savedLayout, setSavedLayout] = useState<FurnitureLayout>()
  const layout = savedLayout ?? initialLayout
  const [notes, setNotes] = useState(() => session
    ? ((Array.isArray(initialLayout?.postits) ? initialLayout.postits : []) as SavedPostit[]).map(fromSavedPostit)
    : readNotes(storageKey))
  useEffect(() => {
    if (session) return
    function syncNotes(event: StorageEvent) {
      if (event.storageArea === window.localStorage && (event.key === storageKey || event.key === null)) {
        setNotes(readNotes(storageKey))
      }
    }
    window.addEventListener('storage', syncNotes)
    return () => window.removeEventListener('storage', syncNotes)
  }, [session, storageKey])

  const postitsRef = useRef<VisitPostits>(null)
  const [visitReadOnly, setVisitReadOnly] = useState(false)
  const receivePostit = useCallback((note: SavedPostit) => {
    setNotes((current) => {
      const existing = current.find((item) => item.id === note.postitId)
      if (!existing) return [...current, fromSavedPostit(note)]
      if (note.resolved && !existing.resolved) {
        return current.map((item) => item === existing ? fromSavedPostit(note) : item)
      }
      return current
    })
  }, [])

  const visitLayoutId = visit?.layoutId
  const syncPostits = useCallback((signal: AbortSignal) => {
    if (!session || !visitLayoutId) return
    void loadSavedPostits(session, visitLayoutId, signal).then((postits) => {
      if (signal.aborted) return
      setNotes((current) => {
        // Keep notes delivered while the REST request was in flight.
        const merged = new Map(current.map((note) => [note.id, note]))
        for (const postit of postits) {
          const existing = merged.get(postit.postitId)
          // A resolve event can arrive after the server took this REST snapshot.
          if (!existing?.resolved || postit.resolved) merged.set(postit.postitId, fromSavedPostit(postit))
        }
        return [...merged.values()]
      })
    }).catch(() => {
      // Keep the current notes if REST is temporarily unavailable.
    })
  }, [session, visitLayoutId])

  const [previewNoteId, setPreviewNoteId] = useState<RoomNote['id']>()
  const [storageError, setStorageError] = useState(false)
  const [serverError, setServerError] = useState('')
  const [serverBusy, setServerBusy] = useState(false)
  const [review, setReview] = useState<ProposalReview>()
  const pendingRequest = useRef(false)
  const popoverPortal = useRef<HTMLDivElement>(null)
  const mayWrite = !visitReadOnly && (!session || session.role === 'owner' || session.permission === 'postit')
  const trimmedText = text.trim()
  const characterCount = Array.from(trimmedText).length
  const isProposal = noteType === 'proposal'
  const needsDestination = isProposal && !destination
  const furniture = layout?.placements ?? room.existingFurniture
  const pickedFurniture = furniture.find((item) => item.instanceId === anchor?.furnitureInstanceId)
  const canPropose = pickedFurniture && ('locked' in pickedFurniture ? !pickedFurniture.locked : pickedFurniture.movable)
  const positionBlocked = !!(isProposal && pickedFurniture && destination &&
    !canPlaceFurniture(room, pickedFurniture, destination, pickedFurniture.rotationDeg))
  const canSave = mayWrite && !serverBusy && characterCount > 0 && characterCount <= noteLimit && !needsDestination && !positionBlocked
  const proposedPosition = destination ?? hoverDestination
  const draftProposal: PlacementProposal | undefined = isProposal && pickedFurniture && proposedPosition
    ? {
      furnitureInstanceId: pickedFurniture.instanceId,
      suggestedPosition: proposedPosition,
      suggestedRotationDeg: pickedFurniture.rotationDeg,
    }
    : undefined
  const preview = notes.find((note) => note.id === previewNoteId)?.proposal ?? draftProposal
  const previewFurniture = furniture.find((item) => item.instanceId === preview?.furnitureInstanceId)
  const reviewedPlacement = review?.previewLayout.placements.find((item) => item.instanceId === preview?.furnitureInstanceId)
  const previewPosition = reviewedPlacement?.position ?? preview?.suggestedPosition
  const previewRotation = reviewedPlacement?.rotationDeg ?? preview?.suggestedRotationDeg
  const previewBlocked = !!(previewPosition && previewRotation !== undefined && previewFurniture &&
    !canPlaceFurniture(room, previewFurniture, previewPosition, previewRotation))

  function selectAnchor(nextAnchor: PostitAnchor) {
    if (!mayWrite || pendingRequest.current) return
    setReview(undefined)
    setPreviewNoteId(undefined)
    setServerError('')
    setAnchor(nextAnchor)
    setNoteType('guestbook')
    if (anchor?.furnitureInstanceId !== nextAnchor.furnitureInstanceId) {
      setDestination(undefined)
      setHoverDestination(undefined)
    }
  }

  function followFloor(event: ThreeEvent<PointerEvent>) {
    if (pendingRequest.current || destination || !isProposal || !pickedFurniture || event.pointerType === 'touch' || event.buttons !== 0) return
    const target = { x: mToMm(event.point.x), z: mToMm(event.point.z) }
    setPreviewNoteId(undefined)
    setHoverDestination((current) =>
      current?.x === target.x && current.z === target.z ? current : target,
    )
  }

  function pickDestination(event: ThreeEvent<MouseEvent>) {
    if (pendingRequest.current || noteType !== 'proposal' || anchor?.targetType !== 'furniture' || event.delta > 4) return
    event.stopPropagation()
    setPreviewNoteId(undefined)
    const target = { x: mToMm(event.point.x), z: mToMm(event.point.z) }
    if (!pickedFurniture) return
    if (!canPlaceFurniture(room, pickedFurniture, target, pickedFurniture.rotationDeg)) {
      setDestination(undefined)
      setHoverDestination(target)
      return
    }
    setHoverDestination(undefined)
    setDestination(target)
  }

  function closeEditor() {
    setAnchor(undefined)
    setText('')
    setNoteType('guestbook')
    setDestination(undefined)
    setHoverDestination(undefined)
  }

  async function saveNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!anchor || !canSave || pendingRequest.current || (isProposal && !draftProposal)) return
    if (session) {
      if (!layout) {
        setServerError('저장된 배치안을 먼저 불러와 주세요.')
        return
      }
      await runRequest('포스트잇을 저장하지 못했어요. 다시 시도해 주세요.', async () => {
        const draft = { type: noteType, anchor, text: trimmedText, color: noteColor, proposal: draftProposal }
        const result = await postitsRef.current?.add(draft)
        if (result && 'postit' in result) {
          receivePostit(result.postit)
        } else if (!result || result.error === 'REST_REQUIRED') {
          const note = await createPostit(session, layout.layoutId, draft)
          receivePostit(note)
          postitsRef.current?.notifySaved(note.postitId)
        } else {
          if (result.error === 'ROOM_FULL') setVisitReadOnly(true)
          throw new Error(result.error)
        }
        closeEditor()
      })
      return
    }

    const latestNotes = new Map([...readNotes(storageKey), ...notes].map((note) => [note.id, note]))
    const currentNotes = Array.from(latestNotes.values())
    const id = currentNotes.reduce((latest, note) => typeof note.id === 'number' ? Math.max(latest, note.id) : latest, 0) + 1
    const updatedNotes = [...currentNotes, { id, type: noteType, anchor, text: trimmedText, color: noteColor, proposal: draftProposal }]
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(updatedNotes))
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
    setNotes(updatedNotes)
    closeEditor()
  }

  async function runRequest(message: string, action: () => Promise<void>) {
    if (pendingRequest.current) return
    pendingRequest.current = true
    setServerBusy(true)
    setServerError('')
    try {
      await action()
    } catch (error) {
      setServerError(error instanceof PostitApiError && error.status === 409
        ? '배치안이 바뀌었어요. 새로고침한 뒤 제안을 다시 검사해 주세요.'
        : message)
    } finally {
      pendingRequest.current = false
      setServerBusy(false)
    }
  }

  function toggleProposal(note: RoomNote) {
    if (pendingRequest.current) return
    if (previewNoteId === note.id) {
      setPreviewNoteId(undefined)
      setReview(undefined)
      return
    }
    if (!session) {
      setPreviewNoteId(note.id)
      return
    }
    const postitId = note.id
    if (session.role !== 'owner' || !layout || typeof postitId !== 'string') return
    closeEditor()
    setReview(undefined)
    setPreviewNoteId(undefined)
    void runRequest('배치 제안을 검사하지 못했어요. 다시 시도해 주세요.', async () => {
      const result = await reviewPostit(session, layout.layoutId, postitId)
      setReview(result)
      setPreviewNoteId(note.id)
    })
  }

  function saveProposal() {
    if (session?.role !== 'owner' || !layout || !review) return
    void runRequest('배치 제안을 적용하지 못했어요. 다시 시도해 주세요.', async () => {
      const next = await applyPostitReview(session, layout, review)
      setSavedLayout(next)
      if (Array.isArray(next.postits)) setNotes((next.postits as SavedPostit[]).map(fromSavedPostit))
      setReview(undefined)
      setPreviewNoteId(undefined)
      closeEditor()
    })
  }

  function resolveNote(note: RoomNote) {
    if (session?.role !== 'owner' || typeof note.id !== 'string') return
    const postitId = note.id
    void runRequest('포스트잇을 해결 처리하지 못했어요. 실시간 서버 연결을 확인해 주세요.', async () => {
      const result = await postitsRef.current?.resolve(postitId)
      if (!result || 'error' in result) throw new Error('Resolve failed')
      receivePostit(result.postit)
      if (previewNoteId === postitId) {
        setPreviewNoteId(undefined)
        setReview(undefined)
      }
    })
  }

  return (
    <main className="postit-page">
      <div className="postit-workspace">
        <section className="postit-editor" aria-label="포스트잇 작성">
          <header className="postit-page__header">
            <h1>포스트잇 남기기</h1>
            <p>{room.name}</p>
            <p>{mayWrite ? '벽이나 가구에 방명록을 남겨보세요. 가구를 누르면 배치도 제안할 수 있어요.' : '방과 포스트잇을 둘러볼 수 있어요.'}</p>
          </header>
          {visitReadOnly && <p role="status">방이 가득 차서 읽기 전용으로 입장했어요.</p>}
          {storageError && <p className="postit-page__warning" role="status">브라우저에 저장하지 못했어요. 새로고침하면 이 메모가 사라질 수 있어요.</p>}
          {serverError && <p className="postit-page__warning" role="alert">{serverError}</p>}
          {serverBusy && <p role="status">서버 응답을 기다리고 있어요…</p>}
          {session && notes.length > 0 && (
            <details className="postit-editor__notes">
              <summary>포스트잇 {notes.length}개</summary>
              <ul>
                {notes.map((note) => (
                  <li key={note.id}>
                    <p>{note.text}</p>
                    {note.resolved && <small>해결됨</small>}
                    {session.role === 'owner' && visit && !note.resolved && (
                      <button type="button" disabled={serverBusy} onClick={() => resolveNote(note)}>해결 처리</button>
                    )}
                    {session.role === 'owner' && note.proposal && (
                      <button type="button" disabled={serverBusy} onClick={() => toggleProposal(note)}>
                        {previewNoteId === note.id ? '미리보기 끄기' : '배치 제안 검사'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {review && (
            <section aria-label="배치 제안 검사 결과">
              <h2>배치 제안 검사 결과</h2>
              {review.analysis && <p>점수 {review.analysis.score}점</p>}
              {review.violations.length > 0 ? (
                <ul>{review.violations.map((item, index) => <li key={index}>{item.message}</li>)}</ul>
              ) : <p>발견된 배치 문제 없음</p>}
              <button className="postit-editor__primary" type="button" disabled={serverBusy} onClick={saveProposal}>제안 적용</button>
            </section>
          )}
          {anchor && mayWrite && <h2>새 포스트잇</h2>}
          {anchor && mayWrite ? (
            <form onSubmit={saveNote}>
              <label htmlFor="postit-type">메모 유형</label>
              <select id="postit-type" value={noteType} disabled={serverBusy} onChange={(event) => {
                setNoteType(event.currentTarget.value === 'proposal' ? 'proposal' : 'guestbook')
                setDestination(undefined)
                setHoverDestination(undefined)
              }}>
                <option value="guestbook">{noteLabels.guestbook}</option>
                <option value="proposal" disabled={!canPropose}>{noteLabels.proposal}</option>
              </select>
              {!canPropose && <small>배치 제안은 이동 가능한 가구에 남길 수 있어요.</small>}
              {noteType === 'proposal' && (
                <small role="status">
                  {positionBlocked || (!destination && hoverDestination && previewBlocked) ? '가구가 벽에 걸쳐요. 방 안쪽을 눌러주세요.' : destination
                    ? '반투명 가구로 배치를 확인하세요. 다른 바닥 위치를 누르면 미리보기가 바뀌어요.'
                    : '바닥 위에서 마우스를 움직이고, 원하는 위치를 클릭해 확정하세요.'}
                </small>
              )}
              <label htmlFor="postit-color">포스트잇 색상</label>
              <select id="postit-color" value={noteColor} disabled={serverBusy} onChange={(event) => setNoteColor(normalizeNoteColor(event.currentTarget.value))}>
                {Object.entries(noteColors).map(([color, { label }]) => <option key={color} value={color}>{label}</option>)}
              </select>
              <label htmlFor="postit-text">포스트잇 내용</label>
              <textarea id="postit-text" rows={2} disabled={serverBusy} placeholder="메모를 입력하세요" value={text} onChange={(event) => setText(event.currentTarget.value)} />
              <div className="postit-editor__actions">
                {isProposal && destination && (
                  <button className="postit-editor__cancel" type="button" disabled={serverBusy} onClick={() => setDestination(undefined)}>
                    위치 다시 고르기
                  </button>
                )}
                <button className="postit-editor__primary" type="submit" disabled={!canSave}>
                  {positionBlocked ? '다른 위치 선택' : needsDestination ? '먼저 바닥 위치 선택' : characterCount === 0 ? '먼저 메모 입력' : '붙이기'}
                </button>
                <button className="postit-editor__cancel" type="button" disabled={serverBusy} onClick={closeEditor}>취소</button>
                <span className="postit-editor__count">{characterCount}/{noteLimit}자</span>
              </div>
            </form>
          ) : null}
          <div className="postit-view__help">드래그로 회전 · 휠로 확대/축소</div>
        </section>
        <section className="postit-view" aria-label="3D 방">
          <div className="postit-view__canvas">
            <div ref={popoverPortal} className="postit-view__popovers" />
            <RoomScene
              room={room}
              layout={layout}
              wrapWall={(wall, surface) => (
                <PostitLayer type="wall" id={wall.id} onAnchor={selectAnchor}>
                  {surface}
                </PostitLayer>
              )}
              wrapFloor={(surface) => {
                const floor = (
                  <group onClick={pickDestination} onPointerMove={followFloor} onPointerOut={() => setHoverDestination(undefined)}>
                    {surface}
                  </group>
                )
                return visit ? <VisitPresence connection={visit} postitsRef={postitsRef} onPostit={receivePostit} onReadOnly={setVisitReadOnly} syncPostits={session ? syncPostits : undefined}>{floor}</VisitPresence> : floor
              }}
              furniture={
                <>
                  {furniture.map((item) => (
                    <PostitLayer
                      key={item.instanceId}
                      type="furniture"
                      id={item.instanceId}
                      position={[mmToM(item.position.x), 0, mmToM(item.position.z)]}
                      rotationY={degToRad(item.rotationDeg)}
                      onAnchor={selectAnchor}
                    >
                      <Furniture items={[{ ...item, position: { x: 0, z: 0 }, rotationDeg: 0 }]} />
                      {notes.filter((note) => note.anchor.furnitureInstanceId === item.instanceId).map((note) => (
                        <PostitMarker
                          key={note.id}
                          anchor={note.anchor}
                          text={note.text}
                          type={note.type}
                          color={note.color}
                          portal={popoverPortal}
                          previewing={previewNoteId === note.id}
                          onTogglePreview={note.proposal && (!session || session.role === 'owner')
                            ? () => toggleProposal(note)
                            : undefined}
                        />
                      ))}
                      {anchor?.furnitureInstanceId === item.instanceId && <PostitMarker anchor={anchor} color={noteColor} />}
                    </PostitLayer>
                  ))}
                  {notes.filter(({ anchor }) =>
                    anchor.targetType === 'floor'
                    || (anchor.targetType === 'wall' && room.walls.some((wall) => wall.id === anchor.targetId))
                    || (anchor.targetType === 'opening' && room.openings.some((opening) => opening.id === anchor.targetId))
                  ).map((note) => (
                    <PostitMarker key={note.id} anchor={note.anchor} text={note.text} type={note.type} color={note.color} portal={popoverPortal} />
                  ))}
                  {anchor?.targetType === 'wall' && <PostitMarker anchor={anchor} color={noteColor} />}
                  {destination && !positionBlocked && (
                    <mesh
                      position={[mmToM(destination.x), 0.01, mmToM(destination.z)]}
                      rotation-x={-Math.PI / 2}
                      raycast={() => null}
                    >
                      <ringGeometry args={[0.085, 0.115, 32]} />
                      <meshBasicMaterial color="#2f6fed" side={DoubleSide} />
                    </mesh>
                  )}
                  {previewPosition && previewRotation !== undefined && previewFurniture && (
                    <mesh
                      position={[mmToM(previewPosition.x), mmToM(previewFurniture.dimensions.height) / 2, mmToM(previewPosition.z)]}
                      rotation-y={degToRad(previewRotation)}
                      raycast={() => null}
                    >
                      <boxGeometry args={[
                        mmToM(previewFurniture.dimensions.width),
                        mmToM(previewFurniture.dimensions.height),
                        mmToM(previewFurniture.dimensions.depth),
                      ]} />
                      <meshBasicMaterial color={previewBlocked ? "#ef4444" : "#2563eb"} transparent opacity={0.4} depthWrite={false} />
                    </mesh>
                  )}
                </>
              }
            />
          </div>
        </section>
      </div>
    </main>
  )
}
