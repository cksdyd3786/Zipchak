// Prisma(PostgreSQL) 방·배치안·초대 저장소 (M0-2). db.ts 가 DATABASE_URL 이 있을 때만 불러온다.
//
// - RoomData·FurnitureLayout 은 data(JSONB)에 통째로 넣는다. 돌려줄 때도 data 를 그대로 쓴다 (컬럼은 조회·조건용).
// - 포스트잇(M5-2)은 layouts.data.postits[] 안에 둔다.
// - updateLayout 은 행 잠금으로 포스트잇 추가와 순서를 정한다. 최신 포스트잇을 보존하고 삭제된 가구의 앵커만 이동한다.
// - appendPostit 은 UPDATE 한 문장으로 postits 배열에 이어 붙인다. version 은 그대로다.
import type { Prisma, PrismaClient } from "@prisma/client";
import { preservePostitAnchors } from "./postitAnchors.js";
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
    return this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ data: Prisma.JsonValue; version: number }[]>`
        SELECT "data", "version" FROM "layouts"
        WHERE "layout_id" = ${layout.layoutId}
        FOR UPDATE`;
      if (!row) throw new Error(`없는 배치안: ${layout.layoutId}`);
      if (row.version !== expectedVersion) return { conflict: row.version };

      const next = { ...layout, postits: preservePostitAnchors(asLayout(row.data), layout) };
      const updated = await tx.layout.update({
        where: { layoutId: layout.layoutId },
        data: { data: json(next), version: next.version, updatedAt: new Date(next.updatedAt) },
        select: { data: true },
      });
      return { layout: asLayout(updated.data) };
    });
  }

  async appendPostit(layoutId: string, postit: Postit, updatedAt: string, expectedVersion?: number) {
    const version = expectedVersion ?? null;
    const rows = await this.prisma.$queryRaw<{ data: Prisma.JsonValue }[]>`
      UPDATE "layouts"
      SET "data" = jsonb_set(
            jsonb_set("data", '{postits}', COALESCE("data" -> 'postits', '[]'::jsonb) || jsonb_build_array(${JSON.stringify(postit)}::jsonb)),
            '{updatedAt}', to_jsonb(${updatedAt}::text)),
          "updated_at" = ${updatedAt}::timestamptz AT TIME ZONE 'UTC'
      WHERE "layout_id" = ${layoutId} AND (${version}::integer IS NULL OR "version" = ${version}::integer)
      RETURNING "data"`;
    return rows.length ? asLayout(rows[0].data) : undefined;
  }

  async resolvePostit(layoutId: string, postitId: string, updatedAt: string) {
    const [row] = await this.prisma.$queryRaw<{ data: Prisma.JsonValue }[]>`
      UPDATE "layouts"
      SET "data" = jsonb_set(
            jsonb_set("data", '{postits}', (
              SELECT jsonb_agg(
                CASE WHEN item ->> 'postitId' = ${postitId}
                     THEN jsonb_set(item, '{resolved}', 'true'::jsonb) ELSE item END
                ORDER BY ordinal)
              FROM jsonb_array_elements("data" -> 'postits') WITH ORDINALITY AS notes(item, ordinal)
            )),
            '{updatedAt}', to_jsonb(${updatedAt}::text)),
          "updated_at" = ${updatedAt}::timestamptz AT TIME ZONE 'UTC'
      WHERE "layout_id" = ${layoutId}
        AND ("data" -> 'postits') @> jsonb_build_array(jsonb_build_object('postitId', ${postitId}::text))
      RETURNING "data"`;
    return row && asLayout(row.data).postits.find((item) => item.postitId === postitId);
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
