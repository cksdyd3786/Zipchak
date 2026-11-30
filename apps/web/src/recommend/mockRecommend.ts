// M2-1 Mock 추천: 엔진(D)·API(E)가 붙기 전, 웹 안에서 배치안 3개를 만든다.
// 규칙은 단순하다 — 가구를 벽에 붙이고, 벽·고정물·다른 가구·문 회전 반경과 겹치지 않게 놓는다.
// 실제 점수·이유는 엔진 POST /v1/layouts:recommend 가 만든다. 이 파일은 시연·개발용이다.
import { fixtureRects, footprint, intersects, rectInsidePolygon, type Rect } from '../layout/collision'
import { doorSwingSectors } from '../scene/doorSwingGeometry'
import type { Dimensions, FurnitureLayout, Placement, Point2, RoomData, RotationDeg } from '../types/schema'
import type { Answers } from './questions'
import { weightsFromAnswers, type Weights } from './weights'

interface Item { category: string; dimensions: Dimensions }

const BED: Item = { category: 'bed', dimensions: { width: 1100, depth: 2000, height: 450 } }
const DESK: Item = { category: 'desk', dimensions: { width: 1200, depth: 600, height: 730 } }
const DESK_WIDE: Item = { category: 'desk', dimensions: { width: 1400, depth: 700, height: 730 } }
const CHAIR: Item = { category: 'chair', dimensions: { width: 500, depth: 500, height: 850 } }
const STORAGE: Item = { category: 'storage', dimensions: { width: 800, depth: 400, height: 900 } }
const WARDROBE: Item = { category: 'wardrobe', dimensions: { width: 1000, depth: 600, height: 2000 } }
const TABLE: Item = { category: 'table', dimensions: { width: 600, depth: 600, height: 400 } }

/** 답 → 놓을 가구 목록 (큰 것부터) */
export function itemsFor(answers: Answers): Item[] {
  const items: Item[] = [BED]
  if (answers.stuff === 'many') items.push(WARDROBE)
  if (answers.deskHours !== 'lt1') items.push(answers.monitors === '2plus' ? DESK_WIDE : DESK)
  if (answers.stuff !== 'few') items.push(STORAGE)
  if (answers.guests === 'weekly' || answers.guests === 'monthly') items.push(TABLE)
  if (answers.deskHours !== 'lt1') items.push(CHAIR)
  return items
}

type Strategy = 'work' | 'cozy' | 'open'
const TITLE: Record<Strategy, string> = { work: '작업 집중형', cozy: '아늑한 침실형', open: '넓은 공간형' }

const ROTS: RotationDeg[] = [0, 90, 180, 270]
const STEP = 100
/** 가구끼리 띄울 간격 (mm). 실제 상품이 자리보다 조금 커도 들어가게 (M3-5) */
const GAP = 100
const grow = (r: Rect, g: number): Rect => ({ minX: r.minX - g, minZ: r.minZ - g, maxX: r.maxX + g, maxZ: r.maxZ + g })

/** 회전별 가구 뒷면(정면의 반대) 모서리. 회전 0 정면 = +Z → 뒷면 = minZ */
function backEdge(r: Rect, rot: RotationDeg) {
  if (rot === 0) return { axis: 'z' as const, at: r.minZ, from: r.minX, to: r.maxX }
  if (rot === 90) return { axis: 'x' as const, at: r.minX, from: r.minZ, to: r.maxZ }
  if (rot === 180) return { axis: 'z' as const, at: r.maxZ, from: r.minX, to: r.maxX }
  return { axis: 'x' as const, at: r.maxX, from: r.minZ, to: r.maxZ }
}

/** 축 정렬 벽 선 위에 모서리가 걸쳐 있는지 */
function onWall(room: RoomData, e: { axis: 'x' | 'z'; at: number; from: number; to: number }) {
  return room.walls.some((w) => {
    if (e.axis === 'z' && w.start.z === e.at && w.end.z === e.at) {
      const lo = Math.min(w.start.x, w.end.x), hi = Math.max(w.start.x, w.end.x)
      return e.from >= lo && e.to <= hi
    }
    if (e.axis === 'x' && w.start.x === e.at && w.end.x === e.at) {
      const lo = Math.min(w.start.z, w.end.z), hi = Math.max(w.start.z, w.end.z)
      return e.from >= lo && e.to <= hi
    }
    return false
  })
}

/** 벽에 닿은 변 개수 (모서리 배치면 2) */
function wallTouches(room: RoomData, r: Rect) {
  const edges = [
    { axis: 'z' as const, at: r.minZ, from: r.minX, to: r.maxX },
    { axis: 'z' as const, at: r.maxZ, from: r.minX, to: r.maxX },
    { axis: 'x' as const, at: r.minX, from: r.minZ, to: r.maxZ },
    { axis: 'x' as const, at: r.maxX, from: r.minZ, to: r.maxZ },
  ]
  return edges.filter((e) => onWall(room, e)).length
}

const center = (r: Rect): Point2 => ({ x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 })
const dist = (a: Point2, b: Point2) => Math.hypot(a.x - b.x, a.z - b.z)

function openingCenters(room: RoomData, type: 'door' | 'window'): Point2[] {
  return room.openings.flatMap((o) => {
    if (o.type !== type) return []
    const w = room.walls.find((x) => x.id === o.wallId)
    if (!w) return []
    const len = Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z)
    const t = (o.offset + o.width / 2) / len
    return [{ x: w.start.x + (w.end.x - w.start.x) * t, z: w.start.z + (w.end.z - w.start.z) * t }]
  })
}

/** 가구 하나의 후보 위치 점수 (클수록 좋음) */
function score(s: Strategy, item: Item, r: Rect, ctx: { doors: Point2[]; windows: Point2[]; placed: { cat: string; r: Rect }[]; touches: number; answers: Answers; w: Weights }) {
  const c = center(r)
  const nearest = (pts: Point2[]) => (pts.length ? Math.min(...pts.map((p) => dist(p, c))) : 0)
  const fromDoor = nearest(ctx.doors)
  const fromWindow = nearest(ctx.windows)
  const near = (cat: string) => {
    const p = ctx.placed.find((x) => x.cat === cat)
    return p ? dist(center(p.r), c) : 0
  }
  const cluster = ctx.placed.length ? Math.min(...ctx.placed.map((p) => dist(center(p.r), c))) : 0
  let v = ctx.touches * 400
  switch (item.category) {
    case 'bed':
      v += fromDoor * (s === 'cozy' ? 1.5 : 0.8) * ctx.w.bedPlacement
      if (ctx.answers.sleepSensitivity === 'yes' || s === 'cozy') v += fromWindow * 0.6
      if (s === 'cozy') v += ctx.touches * 600
      break
    case 'desk':
      v -= fromWindow * (s === 'work' ? 1.5 : 0.4) * ctx.w.daylight
      if (s === 'work') v += near('bed') * 0.8
      break
    case 'chair':
      v -= near('desk') * 3
      v -= ctx.touches * 400 // 의자는 벽보다 책상 앞
      break
    case 'table':
      v -= Math.abs(near('bed') - 1200) * 0.5
      break
    default:
      v -= fromDoor * 0.3 * ctx.w.storageAccess
  }
  if (s === 'open') v -= cluster * 0.6 * ctx.w.openness
  return v
}

function placeAll(room: RoomData, items: Item[], s: Strategy, answers: Answers, w: Weights) {
  // 동선 가중치가 클수록 가구 사이를 더 띄운다 (1.0 → 100mm, 2.0 → 200mm)
  const gap = Math.round(GAP * Math.max(0.5, w.circulation))
  const xs = room.floorPolygon.map((p) => p.x)
  const zs = room.floorPolygon.map((p) => p.z)
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs)
  const roomCenter = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 }
  // 피할 영역: 고정물, 문 회전 반경(바운딩 박스), 기존 가구
  const blocked: Rect[] = [
    ...fixtureRects(room).map((f) => f.rect),
    ...doorSwingSectors(room.walls, room.openings, roomCenter).map((sec) => ({
      minX: Math.min(...sec.polygon.map((p) => p.x)), maxX: Math.max(...sec.polygon.map((p) => p.x)),
      minZ: Math.min(...sec.polygon.map((p) => p.z)), maxZ: Math.max(...sec.polygon.map((p) => p.z)),
    })),
    ...room.existingFurniture.map((f) => footprint(f.position.x, f.position.z, f.dimensions.width, f.dimensions.depth, f.rotationDeg)),
  ]
  const ctx = { doors: openingCenters(room, 'door'), windows: openingCenters(room, 'window'), placed: [] as { cat: string; r: Rect }[], answers, w }
  const out: Placement[] = []
  const missing: string[] = []

  for (const item of items) {
    let best: { v: number; x: number; z: number; rot: RotationDeg; r: Rect } | null = null
    for (const rot of ROTS) {
      for (let x = minX; x <= maxX; x += STEP) {
        for (let z = minZ; z <= maxZ; z += STEP) {
          const r = footprint(x, z, item.dimensions.width, item.dimensions.depth, rot)
          if (!rectInsidePolygon(r, room.floorPolygon)) continue
          if (blocked.some((b) => intersects(r, b)) || ctx.placed.some((p) => intersects(grow(r, gap), p.r))) continue
          const touches = wallTouches(room, r)
          // 침대 외에는 등을 벽에 붙인다 (의자는 예외)
          if (item.category !== 'bed' && item.category !== 'chair' && item.category !== 'table' && !onWall(room, backEdge(r, rot))) continue
          if (item.category === 'bed' && touches === 0) continue
          const v = score(s, item, r, { ...ctx, touches })
          if (!best || v > best.v) best = { v, x, z, rot, r }
        }
      }
    }
    if (!best) {
      missing.push(item.category)
      continue
    }
    ctx.placed.push({ cat: item.category, r: best.r })
    out.push({
      instanceId: `inst_${s}_${item.category}_${out.length + 1}`,
      source: 'custom',
      catalogItemId: null,
      category: item.category,
      dimensions: item.dimensions,
      position: { x: best.x, z: best.z },
      rotationDeg: best.rot,
      locked: false,
    })
  }
  return { placements: out, missing }
}

const REASON: Record<Strategy, string> = {
  work: '책상을 창가에 두고 침대와 떨어뜨려 집중하기 좋게 했어요',
  cozy: '침대를 문에서 먼 모서리에 두어 아늑하게 했어요',
  open: '가구를 한쪽에 모아 가운데 공간을 넓게 비웠어요',
}

/** 전략별 가중치 합 → 클수록 앞에 (M2-5) */
function strategyOrder(w: Weights): Strategy[] {
  const affinity: Record<Strategy, number> = {
    work: w.daylight + w.monitorGlare,
    cozy: w.bedPlacement * 2,
    open: w.openness * 2,
  }
  const tieBreak: Strategy[] = ['cozy', 'work', 'open']
  return [...tieBreak].sort((a, b) => affinity[b] - affinity[a] || tieBreak.indexOf(a) - tieBreak.indexOf(b))
}

/**
 * 배치안 3개 (작업 집중형·아늑한 침실형·넓은 공간형).
 * weights(M2-5)가 없으면 답으로 정한 초기 가중치를 쓴다. 가중치가 큰 쪽 전략을 앞에 둔다.
 */
export function mockRecommend(room: RoomData, answers: Answers, now = new Date(), weights?: Weights): FurnitureLayout[] {
  const w = weights ?? weightsFromAnswers(answers)
  const order = strategyOrder(w)
  const items = itemsFor(answers)
  const t = now.toISOString()
  const existing: Placement[] = room.existingFurniture.map((f) => ({
    instanceId: f.instanceId, source: 'existing', catalogItemId: f.catalogItemId ?? null, category: f.category,
    dimensions: f.dimensions, position: f.position, rotationDeg: f.rotationDeg, locked: !f.movable,
  }))
  return order.map((s, i) => {
    const { placements, missing } = placeAll(room, items, s, answers, w)
    const score = Math.max(50, 88 - i * 4 - missing.length * 10)
    return {
      schemaVersion: '1.0',
      layoutId: `lay_mock_${s}_${room.roomId.replace(/^room_/, '')}`,
      roomId: room.roomId,
      version: 1,
      kind: 'ai_recommendation',
      createdBy: { type: 'engine', id: 'web-mock', displayName: '집착 AI (Mock)' },
      title: TITLE[s],
      placements: [...existing, ...placements],
      analysis: {
        score,
        scoreBreakdown: {},
        violations: [],
        reasons: [REASON[s], ...(missing.length ? [`공간이 부족해 ${missing.join(', ')}은(는) 못 넣었어요`] : [])],
        missingCategories: missing,
      },
      postits: [],
      createdAt: t,
      updatedAt: t,
    }
  })
}
