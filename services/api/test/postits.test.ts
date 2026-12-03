// M5-2 3D 포스트잇 (API 쪽). 메모리 저장소 + 임시 Bearer 인증 + 게스트 X-Invite-Token + 가짜 엔진.
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { unavailable, type EngineClient } from "../src/engine.js";
import { FIXTURES_DIR, readJsonFile } from "../src/paths.js";
import { guestActor } from "../src/routes/postits.js";
import { MemoryStore, type Store } from "../src/store.js";
import type { FurnitureLayout, Postit } from "../src/types.js";
import { startServer, type TestServer } from "./helpers.js";
import { describeStores, openStore, type OpenedStore } from "./stores.js";

type Json = Record<string, any>;

const roomSample = readJsonFile(join(FIXTURES_DIR, "room.sample.json")) as Json;
const layoutSample = readJsonFile(join(FIXTURES_DIR, "layout.sample.json")) as Json;
const { roomId: _r, ownerId: _o, createdAt: _c, updatedAt: _u, ...roomCreate } = roomSample;
const { layoutId: _l, roomId: _lr, version: _v, createdAt: _lc, updatedAt: _lu, ...layoutCreate } = layoutSample;

const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const TOKEN = "secret-realtime-token";

/** 침대(inst_bed_01)를 x=2600 으로 옮기면 문 회전 반경 위반, 그 밖은 위반 없음 */
const engineCalls: Json[] = [];
const fakeEngine: EngineClient = {
  get: async () => ({}),
  post: async (_path, body) => {
    const b = body as Json;
    engineCalls.push(b);
    const bed = b.layout.placements.find((p: Json) => p.instanceId === "inst_bed_01");
    const violations = bed.position.x === 2600 ? [{ code: "DOOR_SWING", instanceId: "inst_bed_01", message: "문이 열리는 자리" }] : [];
    return { violations, analysis: { ...layoutSample.analysis, violations } };
  },
};
const deadEngine: EngineClient = {
  get: async () => {
    throw unavailable("/v1/questions", "엔진에 연결할 수 없습니다");
  },
  post: async (path) => {
    throw unavailable(path, "엔진에 연결할 수 없습니다");
  },
};

describeStores("M5-2 포스트잇", (kind) => {
  /** updateLayout 이 "읽은 뒤 쓰기 전" 에 끼어들 수 있게 훅을 단다 (메모리·Prisma 어느 저장소든) */
  type HookStore = Store & { beforeUpdate?: () => Promise<void> };
  function withUpdateHook(inner: Store): HookStore {
    const hooked = inner as HookStore;
    const original = inner.updateLayout.bind(inner);
    hooked.updateLayout = async (layout: FurnitureLayout, expectedVersion: number) => {
      const hook = hooked.beforeUpdate;
      hooked.beforeUpdate = undefined;
      await hook?.();
      return original(layout, expectedVersion);
    };
    return hooked;
  }

  let api: TestServer;
  let deadApi: TestServer;
  let noTokenApi: TestServer;
  let db: OpenedStore;
  let store: HookStore;
  const deadStore = new MemoryStore();

  beforeAll(async () => {
    db = await openStore(kind);
    store = withUpdateHook(db.store);
    api = await startServer(createApp({ config: loadConfig({ REALTIME_INTERNAL_TOKEN: TOKEN }), store, engine: fakeEngine }));
    deadApi = await startServer(createApp({ config: loadConfig({}), store: deadStore, engine: deadEngine }));
    noTokenApi = await startServer(createApp({ config: loadConfig({}), store: new MemoryStore(), engine: fakeEngine }));
  });
  afterAll(async () => {
    await Promise.all([api, deadApi, noTokenApi].map((s) => s?.close()));
    await db?.close();
  });

  interface CallOptions {
    token?: string;
    invite?: string;
    internal?: string;
    body?: unknown;
    server?: TestServer;
  }

  const call = async (method: string, path: string, { token, invite, internal, body, server = api }: CallOptions = {}) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    if (invite) headers["x-invite-token"] = invite;
    if (internal) headers["x-internal-token"] = internal;
    const res = await fetch(server.url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  };

  /** 포스트잇 없는 방 하나 + 배치안 하나 */
  const setupRoom = async (token = "alice", server = api) => {
    const room = (await call("POST", "/rooms", { token, body: roomCreate, server })).body;
    const layout = (await call("POST", `/rooms/${room.roomId}/layouts`, { token, body: { ...layoutCreate, postits: [] }, server })).body;
    return { roomId: room.roomId as string, layoutId: layout.layoutId as string };
  };

  const invite = async (roomId: string, permission: "view" | "postit", server = api) =>
    (await call("POST", `/rooms/${roomId}/invites`, { token: "alice", body: { permission }, server })).body.inviteToken as string;

  const anchor = { targetType: "wall", targetId: "wall_E", furnitureInstanceId: null, point: { x: 3200, y: 1500, z: 3600 }, normal: { x: -1, y: 0, z: 0 } };
  const guestbook = { type: "guestbook", proposal: null, text: "방 예쁘다!", color: "yellow", anchor };
  const proposal = (x = 2600, rot = 0) => ({
    type: "proposal",
    proposal: { furnitureInstanceId: "inst_bed_01", suggestedPosition: { x, z: 1100 }, suggestedRotationDeg: rot },
    text: "침대를 창가로",
    color: "pink",
    anchor,
  });

  const getLayout = async (layoutId: string, server = api) => (await call("GET", `/layouts/${layoutId}`, { token: "alice", server })).body as FurnitureLayout;

  describe("POST /layouts/:layoutId/postits — 주인", () => {
    it("방명록·제안을 붙인다. 서버 필드와 author 를 서버가 채우고, 보낸 author·postitId·createdAt·resolved 는 버린다", async () => {
      const { layoutId } = await setupRoom();
      const spoof = { author: { type: "guest", id: "guest_fake", displayName: "가짜" }, postitId: "pin_FAKE", createdAt: "2000-01-01T00:00:00Z", resolved: true };
      const a = await call("POST", `/layouts/${layoutId}/postits`, { token: "alice", body: { ...guestbook, ...spoof } });
      expect(a.status).toBe(201);
      expect(a.body.postitId).toMatch(/^pin_/);
      expect(a.body.postitId.slice(4)).toMatch(ULID);
      expect(a.body.postitId).not.toBe("pin_FAKE");
      expect(a.body.resolved).toBe(false);
      expect(Date.parse(a.body.createdAt)).toBeGreaterThan(Date.parse("2020-01-01"));
      expect(a.body.author).toEqual({ type: "user", id: "user_alice", displayName: "alice" });

      const b = await call("POST", `/layouts/${layoutId}/postits`, { token: "alice", body: proposal() });
      expect(b.status).toBe(201);
      expect(b.body.proposal.furnitureInstanceId).toBe("inst_bed_01");

      const saved = await getLayout(layoutId);
      expect(saved.postits.map((p) => p.postitId)).toEqual([a.body.postitId, b.body.postitId]);
    });

    it("남의 배치안은 403, 없는 배치안은 404, 인증 없으면 401", async () => {
      const { layoutId } = await setupRoom();
      expect((await call("POST", `/layouts/${layoutId}/postits`, { token: "bob", body: guestbook })).status).toBe(403);
      expect((await call("POST", `/layouts/lay_NOPE/postits`, { token: "alice", body: guestbook })).status).toBe(404);
      expect((await call("POST", `/layouts/${layoutId}/postits`, { body: guestbook })).status).toBe(401);
    });

    it.each([
      ["text 141자", { ...guestbook, text: "가".repeat(141) }, "/text"],
      ["잘못된 색", { ...guestbook, color: "black" }, "/color"],
      ["anchor 형식 오류", { ...guestbook, anchor: { targetType: "ceiling" } }, "/anchor"],
      ["잘못된 type", { ...guestbook, type: "memo" }, "/type"],
      ["잘못된 회전각", proposal(2600, 45), "/proposal"],
      ["proposal 없는 제안", { ...proposal(), proposal: undefined }, "/"],
      ["없는 furnitureInstanceId", { ...proposal(), proposal: { ...proposal().proposal, furnitureInstanceId: "inst_ghost" } }, "/proposal/furnitureInstanceId"],
    ])("%s → 400 VALIDATION_FAILED", async (_name, body, path) => {
      const { layoutId } = await setupRoom();
      const res = await call("POST", `/layouts/${layoutId}/postits`, { token: "alice", body });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_FAILED");
      expect(res.body.error.details.errors.some((e: Json) => e.path.startsWith(path))).toBe(true);
      expect((await getLayout(layoutId)).postits).toHaveLength(0);
    });
  });

  describe("POST /layouts/:layoutId/postits — 게스트", () => {
    it("permission=postit 게스트가 붙인다. author.id 는 토큰마다 고정(새로고침해도 같음), 다른 토큰이면 다르다", async () => {
      const { roomId, layoutId } = await setupRoom();
      const t1 = await invite(roomId, "postit");
      const t2 = await invite(roomId, "postit");

      const first = await call("POST", `/layouts/${layoutId}/postits`, { invite: t1, body: guestbook });
      expect(first.status).toBe(201);
      expect(first.body.author).toEqual(guestActor(t1));
      expect(first.body.author).toMatchObject({ type: "guest", displayName: "손님" });
      expect(first.body.author.id).toMatch(/^guest_[0-9a-f]{26}$/);

      await call("GET", `/invites/${t1}`); // 새로고침: 초대를 다시 열어도
      const again = await call("POST", `/layouts/${layoutId}/postits`, { invite: t1, body: proposal() });
      expect(again.body.author.id).toBe(first.body.author.id);

      const other = await call("POST", `/layouts/${layoutId}/postits`, { invite: t2, body: guestbook });
      expect(other.body.author.id).not.toBe(first.body.author.id);
    });

    it("view 초대는 403, 다른 배치안은 403, 만료 410, 없는 토큰 401", async () => {
      const { roomId, layoutId } = await setupRoom();
      const view = await invite(roomId, "view");
      expect((await call("POST", `/layouts/${layoutId}/postits`, { invite: view, body: guestbook })).status).toBe(403);

      const postit = await invite(roomId, "postit");
      const other = await setupRoom();
      expect((await call("POST", `/layouts/${other.layoutId}/postits`, { invite: postit, body: guestbook })).status).toBe(403);

      const expired = "inv_01J0EXPIREDPOSTIT00000000";
      await store.createInvite({ inviteToken: expired, roomId, layoutId, permission: "postit", createdBy: "user_alice", createdAt: "2020-01-01T00:00:00.000Z", expiresAt: "2020-01-02T00:00:00.000Z" });
      const gone = await call("POST", `/layouts/${layoutId}/postits`, { invite: expired, body: guestbook });
      expect(gone.status).toBe(410);
      expect(gone.body.error.code).toBe("EXPIRED_INVITE");

      expect((await call("POST", `/layouts/${layoutId}/postits`, { invite: "inv_NOPE", body: guestbook })).status).toBe(401);
    });

    it("게스트는 가구 배치를 바꾸는 PUT·POST 를 여전히 못 한다 (403)", async () => {
      const { roomId, layoutId } = await setupRoom();
      const t = await invite(roomId, "postit");
      const current = await getLayout(layoutId);
      expect((await call("PUT", `/layouts/${layoutId}`, { invite: t, body: current })).status).toBe(403);
      expect((await call("POST", `/rooms/${roomId}/layouts`, { invite: t, body: layoutCreate })).status).toBe(403);
      expect((await call("POST", `/layouts/${layoutId}/postits/pin_X/preview`, { invite: t })).status).toBe(403);
    });
  });

  describe("version 과 PUT", () => {
    it("포스트잇 두 개를 동시에 붙여도 둘 다 남는다 (version 그대로)", async () => {
      const { roomId, layoutId } = await setupRoom();
      const t = await invite(roomId, "postit");
      const [a, b] = await Promise.all([
        call("POST", `/layouts/${layoutId}/postits`, { token: "alice", body: guestbook }),
        call("POST", `/layouts/${layoutId}/postits`, { invite: t, body: proposal() }),
      ]);
      expect([a.status, b.status]).toEqual([201, 201]);
      const saved = await getLayout(layoutId);
      expect(saved.postits.map((p) => p.postitId).sort()).toEqual([a.body.postitId, b.body.postitId].sort());
      expect(saved.version).toBe(1);
    });

    it("포스트잇을 붙여도 version 은 그대로, updatedAt 만 바뀐다. 직후 주인의 PUT 은 409 없이 성공하고 포스트잇이 남는다", async () => {
      const { layoutId } = await setupRoom();
      const before = await getLayout(layoutId);
      const added = await call("POST", `/layouts/${layoutId}/postits`, { token: "alice", body: guestbook });
      const after = await getLayout(layoutId);
      expect(after.version).toBe(before.version);
      expect(after.updatedAt >= before.updatedAt).toBe(true);
      expect(after.postits).toHaveLength(1);

      // 주인 화면은 포스트잇 전의 배치안(postits: [])으로 저장한다
      const put = await call("PUT", `/layouts/${layoutId}`, { token: "alice", body: { ...before, title: "바뀐 제목" } });
      expect(put.status).toBe(200);
      expect(put.body.version).toBe(before.version + 1);
      expect(put.body.postits.map((p: Postit) => p.postitId)).toEqual([added.body.postitId]);
    });

    it("삭제된 가구의 포스트잇만 마지막 월드 좌표의 바닥으로 옮겨 저장한다", async () => {
      const { layoutId } = await setupRoom();
      const before = await getLayout(layoutId);
      const furnitureId = "inst_desk_rec_01";
      const furnitureAnchor = {
        targetType: "furniture", targetId: null, furnitureInstanceId: furnitureId,
        point: { x: 120, y: 600, z: 50 }, normal: { x: 0, y: 0, z: 1 },
      };
      const wall = await call("POST", `/layouts/${layoutId}/postits`, { token: "alice", body: guestbook });
      const attached = await call("POST", `/layouts/${layoutId}/postits`, {
        token: "alice", body: { ...guestbook, color: "purple", anchor: furnitureAnchor },
      });
      expect(attached.status).toBe(201);
      const saved = await call("PUT", `/layouts/${layoutId}`, {
        token: "alice",
        body: { ...before, placements: before.placements.map((p) => p.instanceId === furnitureId
          ? { ...p, position: { x: 1000, z: 1900 }, rotationDeg: 90 } : p) },
      });
      expect(saved.status).toBe(200);
      expect(saved.body.postits).toEqual([wall.body, attached.body]);

      let concurrent: Postit | undefined;
      store.beforeUpdate = async () => {
        const response = await call("POST", `/layouts/${layoutId}/postits`, {
          token: "alice", body: { ...guestbook, color: "blue", anchor: furnitureAnchor },
        });
        expect(response.status).toBe(201);
        concurrent = response.body;
      };
      const removed = await call("PUT", `/layouts/${layoutId}`, {
        token: "alice",
        body: { ...saved.body, placements: before.placements.filter((p) => p.instanceId !== furnitureId) },
      });
      expect(removed.status).toBe(200);
      expect(concurrent).toBeDefined();
      const floor = {
        targetType: "floor", targetId: null, furnitureInstanceId: null,
        point: { x: 1050, y: 0, z: 1780 }, normal: { x: 0, y: 1, z: 0 },
      };
      expect(removed.body.postits).toEqual([
        wall.body, { ...attached.body, anchor: floor }, { ...concurrent, anchor: floor },
      ]);
      expect((await getLayout(layoutId)).postits).toEqual(removed.body.postits);
      expect(await store.appendPostit(layoutId, attached.body, new Date().toISOString(), saved.body.version)).toBeUndefined();
    });

    it("PUT 이 읽은 뒤 쓰기 전에 붙은 포스트잇도 사라지지 않는다", async () => {
      const { layoutId } = await setupRoom();
      const before = await getLayout(layoutId);
      let raced: string | undefined;
      store.beforeUpdate = async () => {
        const r = await call("POST", `/layouts/${layoutId}/postits`, { token: "alice", body: guestbook });
        expect(r.status).toBe(201);
        raced = r.body.postitId;
      };
      const put = await call("PUT", `/layouts/${layoutId}`, { token: "alice", body: { ...before, title: "동시에" } });
      expect(put.status).toBe(200);
      expect(raced).toBeDefined();
      expect(put.body.postits.map((p: Postit) => p.postitId)).toEqual([raced]);
      expect((await getLayout(layoutId)).postits.map((p) => p.postitId)).toEqual([raced]);
    });
  });

  describe("POST /layouts/:layoutId/postits/:postitId/preview", () => {
    const addProposal = async (layoutId: string, body: unknown, server = api) =>
      (await call("POST", `/layouts/${layoutId}/postits`, { token: "alice", body, server })).body.postitId as string;

    it("제안대로 옮긴 배치를 엔진으로 검사한다 — 위반 있음·없음. 원본은 그대로", async () => {
      const { layoutId } = await setupRoom();
      const bad = await addProposal(layoutId, proposal(2600, 0));
      const good = await addProposal(layoutId, proposal(1800, 90));
      const before = await getLayout(layoutId);

      const r1 = await call("POST", `/layouts/${layoutId}/postits/${bad}/preview`, { token: "alice" });
      expect(r1.status).toBe(200);
      expect(r1.body.violations).toEqual([{ code: "DOOR_SWING", instanceId: "inst_bed_01", message: "문이 열리는 자리" }]);
      expect(r1.body.analysis.violations).toEqual(r1.body.violations);
      const bed = r1.body.previewLayout.placements.find((p: Json) => p.instanceId === "inst_bed_01");
      expect(bed).toMatchObject({ position: { x: 2600, z: 1100 }, rotationDeg: 0 });
      expect(engineCalls.at(-1)?.room.roomId).toBe(before.roomId);

      const r2 = await call("POST", `/layouts/${layoutId}/postits/${good}/preview`, { token: "alice" });
      expect(r2.status).toBe(200);
      expect(r2.body.violations).toEqual([]);
      expect(r2.body.previewLayout.placements.find((p: Json) => p.instanceId === "inst_bed_01").rotationDeg).toBe(90);

      expect(await getLayout(layoutId)).toEqual(before);
    });

    it("게스트 403, 남의 배치안 403, 없는 포스트잇 404, proposal 아니면 400", async () => {
      const { roomId, layoutId } = await setupRoom();
      const note = (await call("POST", `/layouts/${layoutId}/postits`, { token: "alice", body: guestbook })).body.postitId;
      const prop = await addProposal(layoutId, proposal());
      const t = await invite(roomId, "postit");
      expect((await call("POST", `/layouts/${layoutId}/postits/${prop}/preview`, { invite: t })).status).toBe(403);
      expect((await call("POST", `/layouts/${layoutId}/postits/${prop}/preview`, { token: "bob" })).status).toBe(403);
      expect((await call("POST", `/layouts/${layoutId}/postits/pin_NOPE/preview`, { token: "alice" })).status).toBe(404);
      expect((await call("POST", `/layouts/${layoutId}/postits/${note}/preview`, { token: "alice" })).status).toBe(400);
    });

    it("엔진이 죽으면 502 ENGINE_UNAVAILABLE (previewLayout 도 주지 않는다)", async () => {
      const { layoutId } = await setupRoom("alice", deadApi);
      const prop = await addProposal(layoutId, proposal(), deadApi);
      const res = await call("POST", `/layouts/${layoutId}/postits/${prop}/preview`, { token: "alice", server: deadApi });
      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe("ENGINE_UNAVAILABLE");
      expect(res.body.previewLayout).toBeUndefined();
    });
  });

  it("내부 토큰과 배치안 주인만 포스트잇을 해결 처리할 수 있다", async () => {
    const { roomId, layoutId } = await setupRoom();
    const added = await call("POST", `/layouts/${layoutId}/postits`, { token: "alice", body: proposal() });
    expect(added.status).toBe(201);
    const path = `/internal/layouts/${layoutId}/postits/${added.body.postitId}/resolve`;
    const guest = await invite(roomId, "postit");
    expect((await call("POST", path, { token: "alice" })).status).toBe(401);
    expect((await call("POST", path, { internal: TOKEN, invite: guest })).status).toBe(403);
    expect((await call("POST", path, { internal: TOKEN, token: "bob" })).status).toBe(403);
    expect((await getLayout(layoutId)).postits[0].resolved).toBe(false);

    const [first, second, other] = await Promise.all([
      call("POST", path, { internal: TOKEN, token: "alice" }),
      call("POST", path, { internal: TOKEN, token: "alice" }),
      call("POST", `/layouts/${layoutId}/postits`, { token: "alice", body: guestbook }),
    ]);
    expect([first.status, second.status, other.status]).toEqual([200, 200, 201]);
    expect(first.body).toEqual({ ...added.body, resolved: true });
    const layout = await getLayout(layoutId);
    expect(layout.postits).toEqual([first.body, other.body]);
    expect(layout.version).toBe(1);
  });

  describe("POST /internal/postits", () => {
    const author = { type: "guest", id: "guest_rt01", displayName: "손님" };

    it("토큰 없음·틀림·길이 다름은 401, 환경변수 미설정이면 항상 401", async () => {
      const { layoutId } = await setupRoom();
      const body = { layoutId, postit: { ...guestbook, author } };
      expect((await call("POST", "/internal/postits", { body })).status).toBe(401);
      expect((await call("POST", "/internal/postits", { internal: "secret-realtime-tokeX", body })).status).toBe(401);
      expect((await call("POST", "/internal/postits", { internal: "short", body })).status).toBe(401);
      expect((await call("POST", "/internal/postits", { internal: TOKEN, body, server: noTokenApi })).status).toBe(401);
      expect((await call("POST", "/internal/postits", { internal: "", body, server: noTokenApi })).status).toBe(401);
    });

    it("맞으면 201. author 는 본문 값을 쓰고, 서버 필드는 채우며, version 은 그대로", async () => {
      const { layoutId } = await setupRoom();
      const before = await getLayout(layoutId);
      const res = await call("POST", "/internal/postits", { internal: TOKEN, body: { layoutId, postit: { ...guestbook, author, postitId: "pin_FAKE", resolved: true } } });
      expect(res.status).toBe(201);
      expect(res.body.author).toEqual(author);
      expect(res.body.postitId).not.toBe("pin_FAKE");
      expect(res.body.resolved).toBe(false);
      const after = await getLayout(layoutId);
      expect(after.version).toBe(before.version);
      expect(after.postits).toHaveLength(1);
    });

    it("없는 layoutId 404, author 없거나 actor 스키마 위반 400, 내용 오류 400", async () => {
      const { layoutId } = await setupRoom();
      expect((await call("POST", "/internal/postits", { internal: TOKEN, body: { layoutId: "lay_NOPE", postit: { ...guestbook, author } } })).status).toBe(404);
      expect((await call("POST", "/internal/postits", { internal: TOKEN, body: { layoutId, postit: guestbook } })).status).toBe(400);
      const badActor = await call("POST", "/internal/postits", { internal: TOKEN, body: { layoutId, postit: { ...guestbook, author: { type: "admin", id: "x" } } } });
      expect(badActor.status).toBe(400);
      expect(badActor.body.error.details.errors.some((e: Json) => e.path.startsWith("/author"))).toBe(true);
      expect((await call("POST", "/internal/postits", { internal: TOKEN, body: { layoutId, postit: { ...guestbook, author, text: "가".repeat(141) } } })).status).toBe(400);
      expect((await call("POST", "/internal/postits", { internal: TOKEN, body: { postit: guestbook } })).status).toBe(400);
    });
  });
});
