// Prisma(PostgreSQL) 이벤트 저장소 (M0-3). db.ts 가 DATABASE_URL 이 있을 때만 불러온다.
// 퍼널은 FUNNEL_SQL 한 문장으로 계산한다 — README "퍼널 SQL" 에 같은 문장을 둔다 (발표 자료용).
import type { Prisma, PrismaClient } from "@prisma/client";
import { FUNNEL_STEPS, type EventRecord, type EventStore, type EventType, type FunnelStep, type TimeRange } from "./events.js";

/**
 * 단계별 퍼널. $1 = from (포함), $2 = to (제외) — ISO 8601 문자열 또는 NULL(제한 없음). created_at 은 UTC timestamp.
 * per_room: 기간 안 이벤트를 방마다 모아 단계별로 있었는지(bool_or).
 * rooms = 그 단계와 앞 단계를 모두 가진 방 수, rooms_with_event = 그 단계 이벤트가 있는 방 수,
 * conversion = rooms / 앞 단계 rooms (소수 4자리, 1단계·앞 단계 0이면 NULL).
 */
export const FUNNEL_SQL = `WITH scoped AS (
  SELECT room_id, type
  FROM events
  WHERE room_id IS NOT NULL
    AND ($1::text IS NULL OR created_at >= ($1::timestamptz AT TIME ZONE 'UTC'))
    AND ($2::text IS NULL OR created_at <  ($2::timestamptz AT TIME ZONE 'UTC'))
),
per_room AS (
  SELECT room_id,
         bool_or(type = 'room_created')     AS s1,
         bool_or(type = 'recommend_viewed') AS s2,
         bool_or(type = 'layout_saved')     AS s3,
         bool_or(type = 'purchase_click')   AS s4,
         bool_or(type = 'invite_created')   AS s5,
         bool_or(type = 'invite_opened')    AS s6,
         bool_or(type = 'postit_added')     AS s7
  FROM scoped
  GROUP BY room_id
),
funnel AS (
            SELECT 1 AS step, 'room_created'     AS type, count(*) FILTER (WHERE s1)                                    AS rooms, count(*) FILTER (WHERE s1) AS rooms_with_event FROM per_room
  UNION ALL SELECT 2,         'recommend_viewed',         count(*) FILTER (WHERE s1 AND s2),                                      count(*) FILTER (WHERE s2) FROM per_room
  UNION ALL SELECT 3,         'layout_saved',             count(*) FILTER (WHERE s1 AND s2 AND s3),                               count(*) FILTER (WHERE s3) FROM per_room
  UNION ALL SELECT 4,         'purchase_click',           count(*) FILTER (WHERE s1 AND s2 AND s3 AND s4),                        count(*) FILTER (WHERE s4) FROM per_room
  UNION ALL SELECT 5,         'invite_created',           count(*) FILTER (WHERE s1 AND s2 AND s3 AND s4 AND s5),                 count(*) FILTER (WHERE s5) FROM per_room
  UNION ALL SELECT 6,         'invite_opened',            count(*) FILTER (WHERE s1 AND s2 AND s3 AND s4 AND s5 AND s6),          count(*) FILTER (WHERE s6) FROM per_room
  UNION ALL SELECT 7,         'postit_added',             count(*) FILTER (WHERE s1 AND s2 AND s3 AND s4 AND s5 AND s6 AND s7),   count(*) FILTER (WHERE s7) FROM per_room
)
SELECT step,
       type,
       rooms::int            AS rooms,
       rooms_with_event::int AS rooms_with_event,
       CASE WHEN step = 1 THEN NULL
            ELSE round(rooms::numeric / NULLIF(lag(rooms) OVER (ORDER BY step), 0), 4)::float8
       END AS conversion
FROM funnel
ORDER BY step`;

type FunnelRow = { step: number; type: string; rooms: number; rooms_with_event: number; conversion: number | null };
type EventRow = {
  id: string;
  type: string;
  roomId: string | null;
  layoutId: string | null;
  itemId: string | null;
  actorId: string | null;
  meta: Prisma.JsonValue;
  createdAt: Date;
};

const toRecord = (row: EventRow): EventRecord => ({
  ...row,
  type: row.type as EventType,
  meta: (row.meta ?? {}) as Record<string, unknown>,
  createdAt: row.createdAt.toISOString(),
});

export class PrismaEventStore implements EventStore {
  constructor(private readonly prisma: PrismaClient) {}

  async record(e: EventRecord) {
    await this.prisma.event.create({
      data: { ...e, meta: e.meta as Prisma.InputJsonValue, createdAt: new Date(e.createdAt) },
    });
  }

  async list(filter: { type?: EventType; roomId?: string } = {}) {
    const rows = await this.prisma.event.findMany({
      where: { ...(filter.type ? { type: filter.type } : {}), ...(filter.roomId ? { roomId: filter.roomId } : {}) },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    return rows.map(toRecord);
  }

  async funnel(range: TimeRange = {}): Promise<FunnelStep[]> {
    const rows = await this.prisma.$queryRawUnsafe<FunnelRow[]>(
      FUNNEL_SQL,
      range.from?.toISOString() ?? null,
      range.to?.toISOString() ?? null,
    );
    if (rows.length !== FUNNEL_STEPS.length || rows.some((r, i) => r.type !== FUNNEL_STEPS[i])) {
      throw new Error("퍼널 SQL 결과가 FUNNEL_STEPS 와 맞지 않습니다");
    }
    return rows.map((r, i) => ({
      step: Number(r.step),
      type: FUNNEL_STEPS[i],
      rooms: Number(r.rooms),
      roomsWithEvent: Number(r.rooms_with_event),
      conversion: r.conversion === null ? null : Number(r.conversion),
    }));
  }
}
