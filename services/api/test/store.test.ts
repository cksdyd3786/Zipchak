// Store 구현(메모리·Prisma)을 HTTP 없이 직접 부른다 (M0-2). 특히 동시에 여러 요청이 와도 잃어버리는 값이 없는지.
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { FIXTURES_DIR, readJsonFile } from "../src/paths.js";
import type { Store } from "../src/store.js";
import type { FurnitureLayout, Postit, RoomData } from "../src/types.js";
import { describeStores, openStore, type OpenedStore } from "./stores.js";

const roomSample = readJsonFile(join(FIXTURES_DIR, "room.sample.json")) as RoomData;
const layoutSample = readJsonFile(join(FIXTURES_DIR, "layout.sample.json")) as FurnitureLayout;
const postitSample = layoutSample.postits[0];

let seq = 0;
const id = (prefix: string) => `${prefix}_01J0STORETEST${String(++seq).padStart(13, "0")}`;

describeStores("Store", (kind) => {
  let db: OpenedStore;
  let store: Store;
  beforeAll(async () => {
    db = await openStore(kind);
    store = db.store;
  });
  afterAll(() => db?.close());

  const setup = async (ownerId = "user_store") => {
    const room = await store.createRoom({ ...roomSample, roomId: id("room"), ownerId });
    const layout = await store.createLayout({ ...layoutSample, layoutId: id("lay"), roomId: room.roomId, version: 1, postits: [] });
    return { room, layout };
  };
  const postit = (n: number): Postit => ({ ...postitSample, postitId: id("pin"), text: `동시 ${n}` });

  it("넣은 값을 그대로 돌려준다 (RoomData·FurnitureLayout·Invite)", async () => {
    const { room, layout } = await setup("user_roundtrip");
    expect(await store.getRoom(room.roomId)).toEqual(room);
    expect(await store.getLayout(layout.layoutId)).toEqual(layout);
    expect(await store.listRoomsByOwner("user_roundtrip")).toEqual([room]);
    expect(await store.listLayoutsByRoom(room.roomId)).toEqual([layout]);
    const invite = {
      inviteToken: id("inv"),
      roomId: room.roomId,
      layoutId: layout.layoutId,
      permission: "postit" as const,
      createdBy: "user_roundtrip",
      createdAt: "2026-12-01T00:00:00.123Z",
      expiresAt: "2026-12-08T00:00:00.123Z",
    };
    expect(await store.createInvite(invite)).toEqual(invite);
    expect(await store.getInvite(invite.inviteToken)).toEqual(invite);
    expect(await store.getRoom("room_nope")).toBeUndefined();
    expect(await store.getLayout("lay_nope")).toBeUndefined();
    expect(await store.getInvite("inv_nope")).toBeUndefined();
  });

  it("updateLayout 동시 두 번 (같은 expectedVersion) → 하나만 성공, 나머지는 conflict", async () => {
    const { layout } = await setup();
    const next = (title: string) => ({ ...layout, title, version: 2, updatedAt: new Date().toISOString() });
    const results = await Promise.all([store.updateLayout(next("A"), 1), store.updateLayout(next("B"), 1)]);
    const ok = results.filter((r) => "layout" in r);
    const conflicts = results.filter((r) => "conflict" in r);
    expect(ok).toHaveLength(1);
    expect(conflicts).toEqual([{ conflict: 2 }]);
    expect((await store.getLayout(layout.layoutId))?.version).toBe(2);
  });

  it("appendPostit 동시 10개 → 10개 모두 남고 version 은 그대로", async () => {
    const { layout } = await setup();
    const added = Array.from({ length: 10 }, (_, n) => postit(n));
    await Promise.all(added.map((p) => store.appendPostit(layout.layoutId, p, new Date().toISOString())));
    const saved = await store.getLayout(layout.layoutId);
    expect(saved?.postits.map((p) => p.postitId).sort()).toEqual(added.map((p) => p.postitId).sort());
    expect(saved?.version).toBe(1);
  });

  it("appendPostit 과 updateLayout 이 동시에 와도 포스트잇이 남고 updatedAt 이 바뀐다", async () => {
    const { layout } = await setup();
    const p = postit(0);
    const at = "2030-01-01T00:00:00.000Z";
    const [, updated] = await Promise.all([
      store.appendPostit(layout.layoutId, p, at),
      store.updateLayout({ ...layout, title: "동시 저장", version: 2, postits: [] }, 1),
    ]);
    expect("layout" in updated).toBe(true);
    const saved = await store.getLayout(layout.layoutId);
    expect(saved?.title).toBe("동시 저장");
    expect(saved?.version).toBe(2);
    expect(saved?.postits.map((x) => x.postitId)).toEqual([p.postitId]);
  });

  it("appendPostit 은 updatedAt 만 바꾸고, 없는 배치안이면 undefined", async () => {
    const { layout } = await setup();
    const at = "2031-02-03T04:05:06.789Z";
    const after = await store.appendPostit(layout.layoutId, postit(1), at);
    expect(after?.updatedAt).toBe(at);
    expect(after?.version).toBe(1);
    expect({ ...after, postits: [], updatedAt: layout.updatedAt }).toEqual(layout);
    expect(await store.appendPostit("lay_nope", postit(2), at)).toBeUndefined();
  });

  it("updateLayout 은 저장된 postits 를 지키고, 없는 배치안이면 던진다", async () => {
    const { layout } = await setup();
    const p = postit(3);
    await store.appendPostit(layout.layoutId, p, layout.updatedAt);
    const r = await store.updateLayout({ ...layout, version: 2, postits: [] }, 1);
    expect("layout" in r && r.layout.postits.map((x) => x.postitId)).toEqual([p.postitId]);
    await expect(store.updateLayout({ ...layout, layoutId: "lay_nope" }, 1)).rejects.toThrow();
  });
});
