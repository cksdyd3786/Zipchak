// Prisma(PostgreSQL) 방·배치안·초대 저장소 (M0-2). db.ts 가 DATABASE_URL 이 있을 때만 불러온다.
//
// - RoomData·FurnitureLayout 은 data(JSONB)에 통째로 넣는다. 돌려줄 때도 data 를 그대로 쓴다 (컬럼은 조회·조건용).
// - 포스트잇(M5-2)은 layouts.data.postits[] 안에 둔다.
// - updateLayout·appendPostit 은 UPDATE 한 문장으로 끝낸다 (읽고-쓰기 사이에 끼어들 틈이 없게):
//   · updateLayout: WHERE version = expectedVersion. 동시에 두 요청이 오면 Postgres 가 행 잠금으로 줄 세우고,
//     뒤 요청은 바뀐 행으로 WHERE 를 다시 보므로 0행 → 409. postits 는 그 순간 DB 에 있는 값을 그대로 둔다.
//   · appendPostit: postits 배열에 jsonb 로 이어 붙인다 → 동시에 붙여도 둘 다 남는다. version 은 그대로.
import type { Prisma, PrismaClient } from "@prisma/client";
import type { Invite, Store } from "./store.js";
import type { FurnitureLayout, Postit, RoomData } from "./types.js";

type InviteRow = {
  inviteToken: string;
  roomId: string;
  layoutId: string;
  permission: string;
  createdBy: string;
  createdAt: Date;
  expiresAt: Date;
};

const json = (value: unknown) => value as Prisma.InputJsonValue;
const asRoom = (data: Prisma.JsonValue) => data as unknown as RoomData;
const asLayout = (data: Prisma.JsonValue) => data as unknown as FurnitureLayout;
const toInvite = (row: InviteRow): Invite => ({
  ...row,
  permission: row.permission as Invite["permission"],
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
});

export class PrismaStore implements Store {
  constructor(private readonly prisma: PrismaClient) {}

  async createRoom(room: RoomData) {
    const row = await this.prisma.room.create({
      data: {
        roomId: room.roomId,
        ownerId: room.ownerId,
        data: json(room),
        createdAt: new Date(room.createdAt),
        updatedAt: new Date(room.updatedAt),
      },
    });
    return asRoom(row.data);
  }

  async getRoom(roomId: string) {
    const row = await this.prisma.room.findUnique({ where: { roomId }, select: { data: true } });
    return row ? asRoom(row.data) : undefined;
  }

  async listRoomsByOwner(ownerId: string) {
    const rows = await this.prisma.room.findMany({ where: { ownerId }, select: { data: true }, orderBy: { updatedAt: "desc" } });
    return rows.map((r) => asRoom(r.data));
  }

  async createLayout(layout: FurnitureLayout) {
    const row = await this.prisma.layout.create({
      data: {
        layoutId: layout.layoutId,
        roomId: layout.roomId,
        version: layout.version,
        data: json(layout),
        createdAt: new Date(layout.createdAt),
        updatedAt: new Date(layout.updatedAt),
      },
    });
    return asLayout(row.data);
  }

  async getLayout(layoutId: string) {
    const row = await this.prisma.layout.findUnique({ where: { layoutId }, select: { data: true } });
    return row ? asLayout(row.data) : undefined;
  }

  async listLayoutsByRoom(roomId: string) {
    const rows = await this.prisma.layout.findMany({ where: { roomId }, select: { data: true }, orderBy: { updatedAt: "desc" } });
    return rows.map((r) => asLayout(r.data));
  }

  async updateLayout(layout: FurnitureLayout, expectedVersion: number) {
    const rows = await this.prisma.$queryRaw<{ data: Prisma.JsonValue }[]>`
      UPDATE "layouts"
      SET "data" = jsonb_set(${JSON.stringify(layout)}::jsonb, '{postits}', COALESCE("data" -> 'postits', '[]'::jsonb)),
          "version" = ${layout.version},
          "updated_at" = ${layout.updatedAt}::timestamptz AT TIME ZONE 'UTC'
      WHERE "layout_id" = ${layout.layoutId} AND "version" = ${expectedVersion}
      RETURNING "data"`;
    if (rows.length) return { layout: asLayout(rows[0].data) };

    const current = await this.prisma.layout.findUnique({ where: { layoutId: layout.layoutId }, select: { version: true } });
    if (!current) throw new Error(`없는 배치안: ${layout.layoutId}`);
    return { conflict: current.version };
  }

  async appendPostit(layoutId: string, postit: Postit, updatedAt: string) {
    const rows = await this.prisma.$queryRaw<{ data: Prisma.JsonValue }[]>`
      UPDATE "layouts"
      SET "data" = jsonb_set(
            jsonb_set("data", '{postits}', COALESCE("data" -> 'postits', '[]'::jsonb) || jsonb_build_array(${JSON.stringify(postit)}::jsonb)),
            '{updatedAt}', to_jsonb(${updatedAt}::text)),
          "updated_at" = ${updatedAt}::timestamptz AT TIME ZONE 'UTC'
      WHERE "layout_id" = ${layoutId}
      RETURNING "data"`;
    return rows.length ? asLayout(rows[0].data) : undefined;
  }

  async createInvite(invite: Invite) {
    const row = await this.prisma.invite.create({
      data: { ...invite, createdAt: new Date(invite.createdAt), expiresAt: new Date(invite.expiresAt) },
    });
    return toInvite(row);
  }

  async getInvite(inviteToken: string) {
    const row = await this.prisma.invite.findUnique({ where: { inviteToken } });
    return row ? toInvite(row) : undefined;
  }
}
