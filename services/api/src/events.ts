// M0-3 퍼널 이벤트. 저장소(EventStore)는 db.ts 가 고른다: DATABASE_URL 이 있으면 events 테이블(events.prisma.ts), 없으면 메모리.
//
// 기록하는 곳 두 가지:
//   1. POST /events (routes/events.ts) — 웹이 직접 보내는 것. 지금은 item_previewed·purchase_click (apps/web/src/market/MarketPanel.tsx)
//   2. API 가 성공 응답 직후 스스로 (recordEvent) — 웹이 안 보내는 단계:
//      room_created · questions_answered · recommend_viewed · layout_saved · invite_created · invite_opened · postit_added
//      기록이 실패해도(던지거나 reject) 본 요청은 이미 성공으로 끝났다 — 경고 로그만 남긴다.
//
// 퍼널(GET /admin/funnel): FUNNEL_STEPS 순서. 기간 안 이벤트를 roomId 별로 모아, 그 단계와 앞 단계를 **모두** 가진 방의 수(rooms)와
// 앞 단계 대비 전환율. 템플릿 방처럼 room_created 가 없는 방은 1단계부터 빠진다. 단계 이벤트가 있는 방 수(roomsWithEvent)도 같이 준다.
import { newId, nowIso } from "./ids.js";

/** docs/openapi.yaml POST /events 의 type enum (웹도 이 이름을 쓴다) */
export const EVENT_TYPES = [
  "room_created",
  "questions_answered",
  "recommend_viewed",
  "layout_saved",
  "item_previewed",
  "purchase_click",
  "invite_created",
  "invite_opened",
  "postit_added",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** 퍼널 단계 순서 (발표용 전환 지표) */
export const FUNNEL_STEPS = [
  "room_created",
  "recommend_viewed",
  "layout_saved",
  "purchase_click",
  "invite_created",
  "invite_opened",
  "postit_added",
] as const satisfies readonly EventType[];

export interface EventRecord {
  /** "evt_" + ULID */
  id: string;
  type: EventType;
  roomId: string | null;
  layoutId: string | null;
  itemId: string | null;
  /** user_... / guest_... / null(익명) */
  actorId: string | null;
  meta: Record<string, unknown>;
  /** ISO 8601 UTC */
  createdAt: string;
}

export type NewEvent = Pick<EventRecord, "type"> & Partial<Omit<EventRecord, "id" | "type" | "createdAt">>;

/** [from, to) — 둘 다 없으면 전체 기간 */
export interface TimeRange {
  from?: Date;
  to?: Date;
}

/** 단계별 방 수 */
export interface FunnelCount {
  type: (typeof FUNNEL_STEPS)[number];
  /** 이 단계와 앞 단계를 모두 가진 방 수 */
  rooms: number;
  /** 이 단계 이벤트가 있는 방 수 (앞 단계와 상관없이) */
  roomsWithEvent: number;
}

export interface FunnelStep extends FunnelCount {
  step: number;
  /** rooms / 앞 단계 rooms (소수 4자리). 1단계이거나 앞 단계가 0이면 null */
  conversion: number | null;
}

export interface EventStore {
  record(event: EventRecord): Promise<void>;
  /** 테스트·디버그용. 오래된 것부터 */
  list(filter?: { type?: EventType; roomId?: string }): Promise<EventRecord[]>;
  /** 단계별 방 수 + 전환율. 메모리는 countFunnel+toFunnel, Prisma 는 FUNNEL_SQL 한 문장 */
  funnel(range?: TimeRange): Promise<FunnelStep[]>;
}

export function buildEvent(e: NewEvent, now: string = nowIso()): EventRecord {
  return {
    id: newId("evt"),
    type: e.type,
    roomId: e.roomId ?? null,
    layoutId: e.layoutId ?? null,
    itemId: e.itemId ?? null,
    actorId: e.actorId ?? null,
    meta: e.meta ?? {},
    createdAt: now,
  };
}

/**
 * 성공 응답 직후 API 가 스스로 남기는 이벤트. 기다리지 않고, 실패해도 던지지 않는다 (본 요청은 이미 끝났다).
 */
export function recordEvent(events: EventStore, e: NewEvent, warn: (msg: string) => void = console.warn): void {
  const fail = (err: unknown) => warn(`[api] 이벤트 ${e.type} 기록 실패 (본 요청은 성공): ${(err as Error)?.message ?? String(err)}`);
  try {
    events.record(buildEvent(e)).catch(fail);
  } catch (err) {
    fail(err);
  }
}

/** 소수 4자리 반올림 (Postgres round(numeric, 4) 와 같게) */
export function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}

/** 단계별 방 수 → 단계 번호 + 앞 단계 대비 전환율 */
export function toFunnel(counts: FunnelCount[]): FunnelStep[] {
  return counts.map((c, i) => {
    const prev = i === 0 ? undefined : counts[i - 1].rooms;
    return { step: i + 1, ...c, conversion: prev ? round4(c.rooms / prev) : null };
  });
}

/** 이벤트 목록 → 단계별 방 수 (메모리 저장소용. Prisma 는 같은 규칙을 SQL 로 — events.prisma.ts FUNNEL_SQL) */
export function countFunnel(events: EventRecord[], range: TimeRange = {}): FunnelCount[] {
  const from = range.from?.getTime();
  const to = range.to?.getTime();
  const perRoom = new Map<string, Set<string>>();
  for (const e of events) {
    if (!e.roomId) continue;
    const t = Date.parse(e.createdAt);
    if (from !== undefined && t < from) continue;
    if (to !== undefined && t >= to) continue;
    let types = perRoom.get(e.roomId);
    if (!types) perRoom.set(e.roomId, (types = new Set()));
    types.add(e.type);
  }
  const rooms = [...perRoom.values()];
  return FUNNEL_STEPS.map((type, i) => ({
    type,
    rooms: rooms.filter((types) => FUNNEL_STEPS.slice(0, i + 1).every((s) => types.has(s))).length,
    roomsWithEvent: rooms.filter((types) => types.has(type)).length,
  }));
}

export class MemoryEventStore implements EventStore {
  private readonly events: EventRecord[] = [];

  async record(event: EventRecord) {
    this.events.push(structuredClone(event));
  }

  async list(filter: { type?: EventType; roomId?: string } = {}) {
    return this.events
      .filter((e) => (filter.type === undefined || e.type === filter.type) && (filter.roomId === undefined || e.roomId === filter.roomId))
      .map((e) => structuredClone(e));
  }

  async funnel(range: TimeRange = {}) {
    return toFunnel(countFunnel(this.events, range));
  }
}
