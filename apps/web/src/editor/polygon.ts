// M1-4 다각형(ㄱ자 등) 방 편집: 꼭짓점 목록 → 벽 자동 생성 → RoomData.
// 순수 함수라서 테스트로 검증한다. 화면은 PolygonEditor.tsx.
import type { Facing, Opening, Point2, RoomData, Wall } from '../types/schema'
import { newRoomId, WALL_THICKNESS } from './buildRoom'

export const MAX_VERTICES = 8
export const MIN_VERTICES = 3
export const MIN_EDGE = 300
export const MAX_OPENINGS_POLY = 4
export const SNAP = 50

export interface PolyOpening {
  key: string
  type: 'door' | 'window'
  /** 몇 번째 벽인가 (0부터, 꼭짓점 i → i+1) */
  wallIndex: number
  offset: number
  width: number
  height: number
  sillHeight: number
  facing: Facing
  hingeSide: 'left' | 'right'
  opensInward: boolean
}

export interface PolyForm {
  name: string
  ceilingHeight: number
  points: Point2[]
  openings: PolyOpening[]
}

export interface PolyError {
  target: string
  message: string
}

export const snap = (v: number) => Math.round(v / SNAP) * SNAP
const len = (a: Point2, b: Point2) => Math.hypot(b.x - a.x, b.z - a.z)

/** 신발끈 공식. 화면(z 아래) 기준 시계 방향이면 양수 */
export function signedArea(pts: Point2[]) {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p.x * q.z - q.x * p.z
  }
  return a / 2
}

/**
 * 저장용으로 정리: 원점 = 바운딩 박스 최소 (0,0), 시계 방향(템플릿·M1-2와 같은 방향), 정수 mm.
 * 반환하는 map[i] = 정리 전 i번째 꼭짓점이 정리 후 몇 번째인지 (벽 번호를 옮길 때 쓴다)
 */
export function normalize(pts: Point2[]): { points: Point2[]; reversed: boolean } {
  const minX = Math.min(...pts.map((p) => p.x))
  const minZ = Math.min(...pts.map((p) => p.z))
  let points = pts.map((p) => ({ x: Math.round(p.x - minX), z: Math.round(p.z - minZ) }))
  const reversed = signedArea(points) < 0
  if (reversed) points = [points[0], ...points.slice(1).reverse()]
  return { points, reversed }
}

/** 두 선분이 (끝점 공유 말고) 교차하는지 */
function segmentsCross(a: Point2, b: Point2, c: Point2, d: Point2) {
  const o = (p: Point2, q: Point2, r: Point2) => Math.sign((q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x))
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0
}

/** 꼭짓점 → 벽 (i번째 벽 = 꼭짓점 i → i+1) */
export function wallsFromPoints(points: Point2[], height: number): Wall[] {
  return points.map((p, i) => ({
    id: `wall_${i + 1}`,
    start: p,
    end: points[(i + 1) % points.length],
    height,
    thickness: WALL_THICKNESS,
  }))
}

export const wallLength = (points: Point2[], i: number) => len(points[i], points[(i + 1) % points.length])

/** 입력 검사. 빈 배열이면 저장 가능 */
export function validatePoly(form: PolyForm): PolyError[] {
  const errors: PolyError[] = []
  const pts = form.points
  if (pts.length < MIN_VERTICES || pts.length > MAX_VERTICES) {
    errors.push({ target: 'points', message: `꼭짓점은 ${MIN_VERTICES}~${MAX_VERTICES}개여야 해요` })
  }
  pts.forEach((_, i) => {
    if (wallLength(pts, i) < MIN_EDGE) errors.push({ target: `wall:${i}`, message: `벽 ${i + 1}이 너무 짧아요 (${MIN_EDGE}mm 이상)` })
  })
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const adjacent = j === i + 1 || (i === 0 && j === pts.length - 1)
      if (adjacent) continue
      if (segmentsCross(pts[i], pts[(i + 1) % pts.length], pts[j], pts[(j + 1) % pts.length])) {
        errors.push({ target: 'points', message: `벽 ${i + 1}과 벽 ${j + 1}이 엇갈려요 (꼬인 모양)` })
      }
    }
  }
  if (Math.abs(signedArea(pts)) < 1_000_000) errors.push({ target: 'points', message: '방이 너무 작아요 (1m² 이상)' })
  if (form.ceilingHeight < 2000 || form.ceilingHeight > 5000) {
    errors.push({ target: 'ceilingHeight', message: '천장 높이는 2000~5000mm여야 해요' })
  }

  if (form.openings.length > MAX_OPENINGS_POLY) errors.push({ target: 'openings', message: `문·창문은 최대 ${MAX_OPENINGS_POLY}개까지예요` })
  for (const o of form.openings) {
    const name = o.type === 'door' ? '문' : '창문'
    if (o.wallIndex < 0 || o.wallIndex >= pts.length) {
      errors.push({ target: o.key, message: `${name}이 붙은 벽이 없어졌어요` })
      continue
    }
    const L = wallLength(pts, o.wallIndex)
    if (o.offset < 0 || o.offset + o.width > L) errors.push({ target: o.key, message: `${name}이 벽 ${o.wallIndex + 1}(${Math.round(L)}mm) 밖으로 나가요` })
    if (o.sillHeight + o.height > form.ceilingHeight) errors.push({ target: o.key, message: `${name}이 천장보다 높아요` })
  }
  for (let i = 0; i < form.openings.length; i++) {
    for (let j = i + 1; j < form.openings.length; j++) {
      const a = form.openings[i]
      const b = form.openings[j]
      if (a.wallIndex === b.wallIndex && a.offset < b.offset + b.width && b.offset < a.offset + a.width) {
        errors.push({ target: b.key, message: `벽 ${a.wallIndex + 1}에서 다른 문·창문과 겹쳐요` })
      }
    }
  }
  return errors
}

/** 변 i의 가운데에 꼭짓점 추가 (최대 8개). 문·창문 벽 번호를 밀어 준다 */
export function addVertex(form: PolyForm, edge: number): PolyForm {
  if (form.points.length >= MAX_VERTICES) return form
  const a = form.points[edge]
  const b = form.points[(edge + 1) % form.points.length]
  const mid = { x: snap((a.x + b.x) / 2), z: snap((a.z + b.z) / 2) }
  const points = [...form.points.slice(0, edge + 1), mid, ...form.points.slice(edge + 1)]
  const half = len(a, mid)
  const openings = form.openings.map((o) => {
    if (o.wallIndex < edge) return o
    if (o.wallIndex > edge) return { ...o, wallIndex: o.wallIndex + 1 }
    // 쪼개진 벽: 뒤쪽 절반에 있으면 새 벽으로 옮긴다
    return o.offset >= half ? { ...o, wallIndex: edge + 1, offset: Math.round(o.offset - half) } : o
  })
  return { ...form, points, openings }
}

/** 꼭짓점 i 삭제 (최소 3개). 그 꼭짓점에 붙은 두 벽(i−1, i)이 하나로 합쳐진다 */
export function removeVertex(form: PolyForm, i: number): PolyForm {
  const n = form.points.length
  if (n <= MIN_VERTICES) return form
  const prev = (i - 1 + n) % n
  const points = form.points.filter((_, k) => k !== i)
  // 합쳐진 벽의 새 번호 = 꼭짓점 i−1의 새 번호
  const merged = i > 0 ? i - 1 : n - 2
  const prevLen = wallLength(form.points, prev)
  const openings = form.openings.map((o) => {
    if (o.wallIndex === prev) return { ...o, wallIndex: merged }
    if (o.wallIndex === i) return { ...o, wallIndex: merged, offset: Math.round(prevLen + o.offset) }
    return { ...o, wallIndex: o.wallIndex > i ? o.wallIndex - 1 : o.wallIndex }
  })
  return { ...form, points, openings }
}

/** 꼭짓점 i를 옮긴다 (50mm 스냅) */
export function moveVertex(form: PolyForm, i: number, p: Point2): PolyForm {
  const points = form.points.map((q, k) => (k === i ? { x: snap(p.x), z: snap(p.z) } : q))
  return { ...form, points }
}

/** PolyForm → RoomData. 템플릿에서 시작했으면 base로 source·sourceMeta·roomId·고정물을 잇는다 */
export function buildRoomFromPoly(form: PolyForm, opts: { base?: RoomData; roomId?: string; now?: Date } = {}): RoomData {
  const { base } = opts
  const minX = Math.min(...form.points.map((p) => p.x))
  const minZ = Math.min(...form.points.map((p) => p.z))
  const { points, reversed } = normalize(form.points)
  const n = points.length
  const walls = wallsFromPoints(points, form.ceilingHeight)
  const now = (opts.now ?? new Date()).toISOString()

  const openings: Opening[] = form.openings.map((o, k) => {
    // 방향을 뒤집었으면 벽 i(i→i+1)는 새 벽 (n − 1 − i)이 되고 거리도 반대쪽에서 잰다
    const wi = reversed ? (n - 1 - o.wallIndex + n) % n : o.wallIndex
    const L = wallLength(points, wi)
    const offset = reversed ? Math.round(L - o.offset - o.width) : o.offset
    return {
      id: `${o.type === 'door' ? 'door' : 'win'}_${k + 1}`,
      type: o.type,
      wallId: walls[wi].id,
      offset,
      width: o.width,
      height: o.height,
      sillHeight: o.type === 'door' ? 0 : o.sillHeight,
      facing: o.type === 'window' ? o.facing : null,
      swing: o.type === 'door' ? { kind: 'hinged', hingeSide: o.hingeSide, opensInward: o.opensInward, maxAngleDeg: 90 } : null,
    }
  })

  const shift = (p: Point2) => ({ x: p.x - minX, z: p.z - minZ })
  return {
    schemaVersion: '1.0',
    roomId: opts.roomId ?? base?.roomId ?? newRoomId(),
    ownerId: base?.ownerId ?? 'user_local',
    name: form.name.trim() || '내 방',
    source: base?.source === 'template' ? 'template' : 'manual',
    ...(base?.sourceMeta ? { sourceMeta: base.sourceMeta } : {}),
    unit: 'mm',
    ceilingHeight: form.ceilingHeight,
    floorPolygon: points,
    walls,
    openings,
    // 원점을 옮겼으면 고정물·기존 가구도 같이 옮긴다
    fixtures: (base?.fixtures ?? []).map((f) => ({
      ...f,
      ...(f.footprint ? { footprint: f.footprint.map(shift) } : {}),
      ...(f.position ? { position: { ...f.position, x: f.position.x - minX, z: f.position.z - minZ } } : {}),
    })),
    existingFurniture: (base?.existingFurniture ?? []).map((f) => ({ ...f, position: shift(f.position) })),
    createdAt: base?.createdAt ?? now,
    updatedAt: now,
  }
}

/**
 * RoomData → PolyForm (템플릿·저장한 방 불러오기).
 * 벽 i가 꼭짓점 i → i+1 인 방(템플릿·M1-2·이 편집기에서 만든 방)을 전제로, 각 벽의 start 꼭짓점으로 번호를 찾는다.
 */
export function roomToPolyForm(room: RoomData): PolyForm | null {
  const pts = room.floorPolygon
  if (pts.length < MIN_VERTICES || pts.length > MAX_VERTICES) return null
  const indexOf = (p: Point2) => pts.findIndex((q) => q.x === p.x && q.z === p.z)
  const openings: PolyOpening[] = []
  for (const [k, o] of room.openings.entries()) {
    if (o.type === 'opening') continue
    const wall = room.walls.find((w) => w.id === o.wallId)
    if (!wall) continue
    const s = indexOf(wall.start)
    const e = indexOf(wall.end)
    if (s < 0 || e < 0) return null
    const forward = e === (s + 1) % pts.length
    const wallIndex = forward ? s : e
    const L = wallLength(pts, wallIndex)
    openings.push({
      key: `p${k + 1}`,
      type: o.type,
      wallIndex,
      offset: forward ? o.offset : Math.round(L - o.offset - o.width),
      width: o.width,
      height: o.height,
      sillHeight: o.sillHeight,
      facing: o.facing ?? null,
      hingeSide: o.swing?.hingeSide ?? 'left',
      opensInward: o.swing?.opensInward ?? true,
    })
  }
  return { name: room.name, ceilingHeight: room.ceilingHeight, points: pts.map((p) => ({ ...p })), openings }
}
