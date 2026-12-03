// 방·배치안·초대 저장소 (M0-2). 메모리 구현은 여기(서버를 다시 켜면 비워진다), PostgreSQL(JSONB) 구현은 store.prisma.ts.
// 고르는 곳은 db.ts 한 군데 (DATABASE_URL 이 있으면 Prisma).
// 메모리 구현은 넣고 꺼낼 때 복사본을 돌려줘서, 라우트가 받은 객체를 고쳐도 저장된 값이 바뀌지 않게 한다.
import { preservePostitAnchors } from "./postitAnchors.js";
import type { FurnitureLayout, Postit, RoomData } from "./types.js";

/** 초대 (M5-1). layoutId 는 만들 때의 최신 배치안으로 고정된다. 시간은 ISO 8601 UTC. */
export interface Invite {
  inviteToken: string;
  roomId: string;
  layoutId: string;
  permission: "view" | "postit";
  /** 만든 사람(방 주인) userId */
  createdBy: string;
  createdAt: string;
  expiresAt: string;
}

export interface Store {
  createRoom(room: RoomData): Promise<RoomData>;
  getRoom(roomId: string): Promise<RoomData | undefined>;
  listRoomsByOwner(ownerId: string): Promise<RoomData[]>;

  createLayout(layout: FurnitureLayout): Promise<FurnitureLayout>;
  getLayout(layoutId: string): Promise<FurnitureLayout | undefined>;
  listLayoutsByRoom(roomId: string): Promise<FurnitureLayout[]>;
  /** expectedVersion 이 저장된 version 과 같을 때만 바꾼다. 다르면 { conflict: 저장된 version } */
  // 저장소에 있는 postits 를 유지하고, 삭제된 가구의 앵커만 바닥으로 옮긴다 (M5-2).
  updateLayout(layout: FurnitureLayout, expectedVersion: number): Promise<{ layout: FurnitureLayout } | { conflict: number }>;
  /**
   * 포스트잇 하나를 저장된 postits 끝에 붙이고 updatedAt 을 바꾼다. version 은 바꾸지 않는다 (M5-2).
   * 배치안이 없거나 지정한 version 과 다르면 undefined.
   */
  appendPostit(layoutId: string, postit: Postit, updatedAt: string, expectedVersion?: number): Promise<FurnitureLayout | undefined>;

  resolvePostit(layoutId: string, postitId: string, updatedAt: string): Promise<Postit | undefined>;

  createInvite(invite: Invite): Promise<Invite>;
  /** 만료 여부는 보지 않는다 — 판단은 호출하는 쪽(410) */
  getInvite(inviteToken: string): Promise<Invite | undefined>;
}

export class MemoryStore implements Store {
  private rooms = new Map<string, RoomData>();
  private layouts = new Map<string, FurnitureLayout>();
  private invites = new Map<string, Invite>();

  async createRoom(room: RoomData) {
    this.rooms.set(room.roomId, structuredClone(room));
    return structuredClone(room);
  }

  async getRoom(roomId: string) {
    const room = this.rooms.get(roomId);
    return room && structuredClone(room);
  }

  async listRoomsByOwner(ownerId: string) {
    return [...this.rooms.values()].filter((r) => r.ownerId === ownerId).map((r) => structuredClone(r));
  }

  async createLayout(layout: FurnitureLayout) {
    this.layouts.set(layout.layoutId, structuredClone(layout));
    return structuredClone(layout);
  }

  async getLayout(layoutId: string) {
    const layout = this.layouts.get(layoutId);
    return layout && structuredClone(layout);
  }

  async listLayoutsByRoom(roomId: string) {
    return [...this.layouts.values()].filter((l) => l.roomId === roomId).map((l) => structuredClone(l));
  }

  async updateLayout(layout: FurnitureLayout, expectedVersion: number) {
    const current = this.layouts.get(layout.layoutId);
    if (!current) throw new Error(`없는 배치안: ${layout.layoutId}`);
    if (current.version !== expectedVersion) return { conflict: current.version };
    const next = { ...structuredClone(layout), postits: preservePostitAnchors(current, layout) };
    this.layouts.set(layout.layoutId, next);
    return { layout: structuredClone(next) };
  }

  async appendPostit(layoutId: string, postit: Postit, updatedAt: string, expectedVersion?: number) {
    const current = this.layouts.get(layoutId);
    if (!current || (expectedVersion !== undefined && current.version !== expectedVersion)) return undefined;
    const next = { ...current, postits: [...current.postits, structuredClone(postit)], updatedAt };
    this.layouts.set(layoutId, next);
    return structuredClone(next);
  }

  async resolvePostit(layoutId: string, postitId: string, updatedAt: string) {
    const current = this.layouts.get(layoutId);
    const postit = current?.postits.find((item) => item.postitId === postitId);
    if (!current || !postit) return undefined;
    const resolved = { ...postit, resolved: true };
    this.layouts.set(layoutId, {
      ...current,
      postits: current.postits.map((item) => item.postitId === postitId ? resolved : item),
      updatedAt,
    });
    return structuredClone(resolved);
  }

  async createInvite(invite: Invite) {
    this.invites.set(invite.inviteToken, structuredClone(invite));
    return structuredClone(invite);
  }

  async getInvite(inviteToken: string) {
    const invite = this.invites.get(inviteToken);
    return invite && structuredClone(invite);
  }
}
