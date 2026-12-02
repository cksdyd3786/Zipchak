// M0-3 퍼널 이벤트. [memory]·[postgres](TEST_DATABASE_URL 있을 때만) 두 번 돈다.
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { EngineClient } from "../src/engine.js";
import {
  buildEvent,
  countFunnel,
  FUNNEL_STEPS,
  MemoryEventStore,
  recordEvent,
  toFunnel,
  type EventRecord,
  type EventStore,
  type EventType,
} from "../src/events.js";
import { FIXTURES_DIR, readJsonFile } from "../src/paths.js";
import { parseRange } from "../src/routes/events.js";
import { guestActor } from "../src/routes/postits.js";
import { loadTemplates } from "../src/routes/templates.js";
import { MemoryStore } from "../src/store.js";
import { startServer, type TestServer } from "./helpers.js";
import { describeStores, openStore, type OpenedStore } from "./stores.js";

type Json = Record<string, any>;

const roomSample = readJsonFile(join(FIXTURES_DIR, "room.sample.json")) as Json;
const layoutSample = readJsonFile(join(FIXTURES_DIR, "layout.sample.json")) as Json;
const { roomId: _r, ownerId: _o, createdAt: _c, updatedAt: _u, ...roomCreate } = roomSample;
const { layoutId: _l, roomId: _lr, version: _v, createdAt: _lc, updatedAt: _lu, ...layoutCreate } = layoutSample;
const anchor = { targetType: "wall", targetId: "wall_E", furnitureInstanceId: null, point: { x: 3200, y: 1500, z: 3600 }, normal: { x: -1, y: 0, z: 0 } };
const guestbook = { type: "guestbook", proposal: null, text: "방 예쁘다!", color: "yellow", anchor };

const TOKEN = "secret-realtime-token";
const ADMIN = "boss@example.ac.kr";
const EVT_ID = /^evt_[0-9A-HJKMNP-TV-Z]{26}$/;
const template = loadTemplates()[0];

const fakeEngine: EngineClient = {
  get: async () => ({}),
  post: async (path) =>
    path === "/v1/layouts:recommend" ? { layouts: [layoutSample, layoutSample], partial: false } : { violations: [], analysis: layoutSample.analysis },
};

/** 비동기 기록(recordEvent)이 끝날 때까지 기다린다 */
async function eventually(check: () => Promise<void>, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  for (;;) {
    try {
      return await check();
    } catch (err) {
      if (Date.now() - start > timeoutMs) throw err;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

describeStores("M0-3 퍼널 이벤트", (kind) => {
  let server: TestServer;
  let db: OpenedStore;
  beforeAll(async () => {
    db = await openStore(kind);
    const config = loadConfig({ REALTIME_INTERNAL_TOKEN: TOKEN, ADMIN_EMAILS: `${ADMIN.toUpperCase()}, other@example.ac.kr` });
    server = await startServer(createApp({ config, store: db.store, events: db.events, users: db.users, engine: fakeEngine }));
  });
  afterAll(async () => {
    await server?.close();
    await db?.close();
  });

  const call = async (method: string, path: string, opts: { token?: string; invite?: string; internal?: string; body?: unknown } = {}) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    if (opts.invite) headers["x-invite-token"] = opts.invite;
    if (opts.internal) headers["x-internal-token"] = opts.internal;
    const res = await fetch(server.url + path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as Json) : undefined };
  };

  /** type·roomId 로 골라 정확히 n 개가 될 때까지 기다린다 */
  const expectEvents = async (type: EventType, roomId: string, n: number): Promise<EventRecord[]> => {
    let found: EventRecord[] = [];
    await eventually(async () => {
      found = await db.events.list({ type, roomId });
      expect(found).toHaveLength(n);
    });
    return found;
  };

  const newRoom = async (token = "alice") => {
    const res = await call("POST", "/rooms", { token, body: roomCreate });
    expect(res.status).toBe(201);
    return res.body as Json;
  };
  const newLayout = async (roomId: string, token = "alice") => {
    const res = await call("POST", `/rooms/${roomId}/layouts`, { token, body: layoutCreate });
    expect(res.status).toBe(201);
    return res.body as Json;
  };
  const newInvite = async (roomId: string, token = "alice") => {
    const res = await call("POST", `/rooms/${roomId}/invites`, { token, body: { permission: "postit" } });
    expect(res.status).toBe(201);
    return res.body as Json;
  };

  describe("POST /events (웹이 보내는 이벤트)", () => {
    it("익명 → 202, 본문 그대로 + actorId null 로 저장", async () => {
      const body = { type: "purchase_click", roomId: "room_web_1", layoutId: "lay_web_1", itemId: "cat_desk_micke_730", meta: { from: "panel" } };
      const res = await call("POST", "/events", { body });
      expect(res.status).toBe(202);
      expect(res.body).toBeUndefined();
      const [e] = await expectEvents("purchase_click", "room_web_1", 1);
      expect(e).toEqual({ ...body, id: expect.stringMatching(EVT_ID), actorId: null, createdAt: expect.any(String) });
      expect(new Date(e.createdAt).toISOString()).toBe(e.createdAt);
    });

    it("type 만 보내도 202 (나머지는 null, meta 는 {})", async () => {
      expect((await call("POST", "/events", { body: { type: "item_previewed", roomId: "room_web_2" } })).status).toBe(202);
      const [e] = await expectEvents("item_previewed", "room_web_2", 1);
      expect(e).toMatchObject({ layoutId: null, itemId: null, actorId: null, meta: {} });
    });

    it("Bearer 사용자 → actorId = userId", async () => {
      expect((await call("POST", "/events", { token: "alice", body: { type: "item_previewed", roomId: "room_web_3" } })).status).toBe(202);
      const [e] = await expectEvents("item_previewed", "room_web_3", 1);
      expect(e.actorId).toBe("user_alice");
    });

    it("X-Invite-Token 게스트 → actorId = guest_<토큰 해시> (포스트잇 author 와 같은 값)", async () => {
      const room = await newRoom();
      await newLayout(room.roomId);
      const invite = await newInvite(room.roomId);
      expect((await call("POST", "/events", { invite: invite.inviteToken, body: { type: "purchase_click", roomId: room.roomId } })).status).toBe(202);
      const [e] = await expectEvents("purchase_click", room.roomId, 1);
      expect(e.actorId).toBe(guestActor(invite.inviteToken).id);
    });

    it("틀린 토큰은 막지 않고 익명으로 기록 (화면 동작을 막지 않는다)", async () => {
      const fakeRealId = "user_01ARZ3NDEKTSV4RRFFQ69G5FAV"; // 실제 사용자 ID 모양 → 데모 규칙으로도 거절
      expect((await call("POST", "/events", { token: fakeRealId, body: { type: "item_previewed", roomId: "room_web_4" } })).status).toBe(202);
      expect((await call("POST", "/events", { invite: "inv_NOPE", body: { type: "item_previewed", roomId: "room_web_4" } })).status).toBe(202);
      const found = await expectEvents("item_previewed", "room_web_4", 2);
      expect(found.map((e) => e.actorId)).toEqual([null, null]);
    });

    it.each([
      ["잘못된 type", { type: "scan_started" }],
      ["예전 이름(이슈 목록)", { type: "recommend_view" }],
      ["type 없음", { roomId: "room_x" }],
      ["모르는 필드", { type: "purchase_click", price: 1000 }],
      ["meta 가 객체 아님", { type: "purchase_click", meta: "x" }],
      ["roomId 가 숫자", { type: "purchase_click", roomId: 3 }],
    ])("%s → 400 VALIDATION_FAILED, 기록 안 됨", async (_name, body) => {
      const before = (await db.events.list()).length;
      const res = await call("POST", "/events", { body });
      expect(res.status).toBe(400);
      expect(res.body?.error.code).toBe("VALIDATION_FAILED");
      expect((await db.events.list()).length).toBe(before);
    });
  });

  describe("API 가 스스로 남기는 이벤트 (성공 응답 직후, 하나씩)", () => {
    it("POST /rooms → room_created", async () => {
      const room = await newRoom();
      const [e] = await expectEvents("room_created", room.roomId, 1);
      expect(e).toMatchObject({ actorId: "user_alice", layoutId: null, itemId: null, meta: { source: roomCreate.source } });
    });

    it("추천 성공 (내 저장된 방) → questions_answered · recommend_viewed 하나씩, actor = 사용자", async () => {
      const room = await newRoom();
      const res = await call("POST", `/rooms/${room.roomId}/recommend`, { token: "alice", body: { answers: { deskHours: "gt4" } } });
      expect(res.status).toBe(200);
      const [q] = await expectEvents("questions_answered", room.roomId, 1);
      const [v] = await expectEvents("recommend_viewed", room.roomId, 1);
      expect(q).toMatchObject({ actorId: "user_alice", meta: { answers: { deskHours: "gt4" } } });
      expect(v).toMatchObject({ actorId: "user_alice", meta: { layouts: 2 } });
    });

    it("추천 성공 (템플릿 방, 인증 없음) → actor null", async () => {
      const before = (await db.events.list({ type: "recommend_viewed", roomId: template.roomId })).length;
      expect((await call("POST", `/rooms/${template.roomId}/recommend`, { body: { answers: {} } })).status).toBe(200);
      const found = await expectEvents("recommend_viewed", template.roomId, before + 1);
      expect(found.at(-1)?.actorId).toBeNull();
    });

    it("POST /rooms/:roomId/layouts → layout_saved(create), PUT /layouts/:id → layout_saved(update)", async () => {
      const room = await newRoom();
      const layout = await newLayout(room.roomId);
      await expectEvents("layout_saved", room.roomId, 1);
      const put = await call("PUT", `/layouts/${layout.layoutId}`, { token: "alice", body: { ...layout, title: "바꿈" } });
      expect(put.status).toBe(200);
      const [created, updated] = await expectEvents("layout_saved", room.roomId, 2);
      expect(created).toMatchObject({ layoutId: layout.layoutId, actorId: "user_alice", meta: { action: "create", version: 1 } });
      expect(updated).toMatchObject({ layoutId: layout.layoutId, actorId: "user_alice", meta: { action: "update", version: 2 } });
    });

    it("POST /rooms/:roomId/invites → invite_created, GET /invites/:token → invite_opened (actor = 게스트)", async () => {
      const room = await newRoom();
      const layout = await newLayout(room.roomId);
      const invite = await newInvite(room.roomId);
      const [c] = await expectEvents("invite_created", room.roomId, 1);
      expect(c).toMatchObject({ layoutId: layout.layoutId, actorId: "user_alice", meta: { permission: "postit" } });

      expect((await call("GET", `/invites/${invite.inviteToken}`)).status).toBe(200);
      const [o] = await expectEvents("invite_opened", room.roomId, 1);
      expect(o).toMatchObject({ layoutId: layout.layoutId, actorId: guestActor(invite.inviteToken).id, meta: { permission: "postit" } });
      // QR 이미지는 열람으로 세지 않는다
      const qr = await fetch(`${server.url}/invites/${invite.inviteToken}/qr.png`);
      expect(qr.status).toBe(200);
      await qr.arrayBuffer();
      await expectEvents("invite_opened", room.roomId, 1);
    });

    it("POST /layouts/:id/postits(게스트) · /internal/postits(실시간) → postit_added 하나씩", async () => {
      const room = await newRoom();
      const layout = await newLayout(room.roomId);
      const invite = await newInvite(room.roomId);
      const res = await call("POST", `/layouts/${layout.layoutId}/postits`, { invite: invite.inviteToken, body: guestbook });
      expect(res.status).toBe(201);
      const [g] = await expectEvents("postit_added", room.roomId, 1);
      expect(g).toMatchObject({
        layoutId: layout.layoutId,
        actorId: guestActor(invite.inviteToken).id,
        meta: { postitId: res.body?.postitId, postitType: "guestbook", via: "api" },
      });

      const author = { type: "guest", id: "guest_realtime01", displayName: "손님" };
      const internal = await call("POST", "/internal/postits", { internal: TOKEN, body: { layoutId: layout.layoutId, postit: { ...guestbook, author } } });
      expect(internal.status).toBe(201);
      const [, r] = await expectEvents("postit_added", room.roomId, 2);
      expect(r).toMatchObject({ actorId: "guest_realtime01", meta: { via: "realtime" } });
    });

    it("실패한 요청은 남기지 않는다", async () => {
      const before = await db.events.list();
      expect((await call("POST", "/rooms", { token: "alice", body: { ...roomCreate, floorPolygon: [] } })).status).toBe(400);
      expect((await call("GET", "/invites/inv_NOPE")).status).toBe(404);
      expect((await call("POST", "/rooms/room_NOPE/recommend", { token: "alice", body: { answers: {} } })).status).toBe(404);
      await new Promise((r) => setTimeout(r, 300));
      expect(await db.events.list()).toEqual(before);
    });
  });

  describe("GET /admin/funnel", () => {
    const login = async (email: string) => {
      const res = await call("POST", "/auth/login", { body: { email, password: "password1234" } });
      expect(res.status).toBe(200);
      return res.body?.accessToken as string;
    };

    it("관리자(ADMIN_EMAILS 의 JWT, 대소문자 무시) → 200, 단계 7개 순서대로", async () => {
      const res = await call("GET", "/admin/funnel", { token: await login(ADMIN) });
      expect(res.status).toBe(200);
      expect(res.body?.steps.map((s: Json) => s.type)).toEqual([...FUNNEL_STEPS]);
      expect(res.body).toMatchObject({ from: null, to: null });
    });

    it("일반 사용자 JWT → 403, 데모 토큰 → 403, 토큰 없음 → 401", async () => {
      expect((await call("GET", "/admin/funnel", { token: await login("someone@example.ac.kr") })).status).toBe(403);
      for (const demo of ["demo", "boss", "user_demo"]) {
        const res = await call("GET", "/admin/funnel", { token: demo });
        expect(res.status).toBe(403);
        expect(res.body?.error.code).toBe("FORBIDDEN");
      }
      expect((await call("GET", "/admin/funnel")).status).toBe(401);
    });

    it("전환율: 단계와 앞 단계를 모두 가진 방 수 / 앞 단계 (기간 밖·roomId 없는 이벤트는 뺀다)", async () => {
      // 다른 테스트의 이벤트(지금 시각)와 섞이지 않게 2020년 1월에 넣는다
      const at = (day: number) => `2020-01-${String(day).padStart(2, "0")}T12:00:00.000Z`;
      const put = (roomId: string | null, types: EventType[], day = 10) =>
        Promise.all(types.map((type) => db.events.record(buildEvent({ type, roomId }, at(day)))));
      await put("room_fA", [...FUNNEL_STEPS, "questions_answered", "item_previewed"]);
      await put("room_fB", ["room_created", "recommend_viewed", "layout_saved", "layout_saved"]);
      await put("room_fC", ["room_created", "recommend_viewed"]);
      await put("room_fD", ["room_created"]);
      await put("room_fE", ["recommend_viewed", "purchase_click"]); // 템플릿처럼 room_created 없음
      await put(null, ["purchase_click"]);
      await put("room_fD", ["layout_saved", "recommend_viewed"], 31); // 기간 밖 (to=2020-01-30 → 31일 0시 전까지)
      await put("room_fZ", ["room_created"], 1); // 기간 밖 (from=2020-01-02)

      const token = await login(ADMIN);
      const res = await call("GET", "/admin/funnel?from=2020-01-02&to=2020-01-30", { token });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        from: "2020-01-02T00:00:00.000Z",
        to: "2020-01-31T00:00:00.000Z",
        steps: [
          { step: 1, type: "room_created", rooms: 4, roomsWithEvent: 4, conversion: null },
          { step: 2, type: "recommend_viewed", rooms: 3, roomsWithEvent: 4, conversion: 0.75 },
          { step: 3, type: "layout_saved", rooms: 2, roomsWithEvent: 2, conversion: 0.6667 },
          { step: 4, type: "purchase_click", rooms: 1, roomsWithEvent: 2, conversion: 0.5 },
          { step: 5, type: "invite_created", rooms: 1, roomsWithEvent: 1, conversion: 1 },
          { step: 6, type: "invite_opened", rooms: 1, roomsWithEvent: 1, conversion: 1 },
          { step: 7, type: "postit_added", rooms: 1, roomsWithEvent: 1, conversion: 1 },
        ],
      });

      // 시각 경계: from 포함, to 제외
      const edge = await call("GET", `/admin/funnel?from=${encodeURIComponent(at(10))}&to=${encodeURIComponent("2020-01-10T12:00:00.001Z")}`, { token });
      expect(edge.body?.steps[0].rooms).toBe(4);
      const before = await call("GET", `/admin/funnel?from=2020-01-02&to=${encodeURIComponent(at(10))}`, { token });
      expect(before.body?.steps[0].rooms).toBe(0);

      // 이벤트 없는 기간 → 모두 0, 전환율 null
      const empty = await call("GET", "/admin/funnel?from=2019-01-01&to=2019-01-31", { token });
      expect(empty.body?.steps.every((s: Json) => s.rooms === 0 && s.conversion === null)).toBe(true);
    });

    it.each(["from=yesterday", "to=2020-13-01T00:00Z", "from=2020-01-01T00:00:00", "from=2020-02-01&to=2020-01-01", "from=2020-01-01&from=2020-01-02"])(
      "잘못된 기간 %s → 400",
      async (qs) => {
        const res = await call("GET", `/admin/funnel?${qs}`, { token: await login(ADMIN) });
        expect(res.status).toBe(400);
        expect(res.body?.error.code).toBe("VALIDATION_FAILED");
      },
    );
  });
});

describe("이벤트 기록이 실패해도 본 요청은 성공", () => {
  const throwing: EventStore = {
    record: () => {
      throw new Error("동기 실패");
    },
    list: async () => [],
    funnel: async () => [],
  };
  const rejecting: EventStore = { ...throwing, record: async () => Promise.reject(new Error("DB 끊김")) };

  it.each([
    ["record 가 던짐", throwing],
    ["record 가 reject", rejecting],
  ])("%s → 방·배치안·초대·열람·포스트잇·추천 모두 성공, 경고 로그만", async (_name, events) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const app = createApp({ config: loadConfig({ REALTIME_INTERNAL_TOKEN: TOKEN }), store: new MemoryStore(), events, engine: fakeEngine });
    const s = await startServer(app);
    try {
      const req = async (method: string, path: string, body?: unknown, headers: Record<string, string> = { authorization: "Bearer alice" }) => {
        const res = await fetch(s.url + path, { method, headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body) });
        return { status: res.status, body: (await res.json()) as Json };
      };
      const room = await req("POST", "/rooms", roomCreate);
      expect(room.status).toBe(201);
      const layout = await req("POST", `/rooms/${room.body.roomId}/layouts`, layoutCreate);
      expect(layout.status).toBe(201);
      expect((await req("PUT", `/layouts/${layout.body.layoutId}`, layout.body)).status).toBe(200);
      const invite = await req("POST", `/rooms/${room.body.roomId}/invites`, { permission: "postit" });
      expect(invite.status).toBe(201);
      expect((await req("GET", `/invites/${invite.body.inviteToken}`, undefined, {})).status).toBe(200);
      expect((await req("POST", `/layouts/${layout.body.layoutId}/postits`, guestbook)).status).toBe(201);
      const author = { type: "guest", id: "guest_x", displayName: "손님" };
      expect((await req("POST", "/internal/postits", { layoutId: layout.body.layoutId, postit: { ...guestbook, author } }, { "x-internal-token": TOKEN })).status).toBe(201);
      expect((await req("POST", `/rooms/${room.body.roomId}/recommend`, { answers: {} })).status).toBe(200);
      await new Promise((r) => setTimeout(r, 50));
      const messages = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes("이벤트"));
      expect(messages.length).toBe(9); // room 1 + layout 2 + invite 2 + postit 2 + 추천 2
      expect(messages.every((m) => m.includes("본 요청은 성공"))).toBe(true);
    } finally {
      await s.close();
      warn.mockRestore();
    }
  });

  it("recordEvent 는 던지지 않는다", () => {
    const warn = vi.fn();
    expect(() => recordEvent(throwing, { type: "room_created" }, warn)).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("퍼널 계산 (순수 함수)", () => {
  it("toFunnel: 앞 단계 대비, 소수 4자리, 앞 단계 0 이면 null", () => {
    const counts = FUNNEL_STEPS.map((type, i) => ({ type, rooms: [3, 2, 0, 0, 0, 0, 0][i], roomsWithEvent: 0 }));
    expect(toFunnel(counts).map((s) => s.conversion)).toEqual([null, 0.6667, 0, null, null, null, null]);
    expect(toFunnel(counts).map((s) => s.step)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("countFunnel: 같은 방의 같은 이벤트 여러 번은 한 번으로", async () => {
    const store = new MemoryEventStore();
    for (let i = 0; i < 3; i++) await store.record(buildEvent({ type: "room_created", roomId: "room_1" }));
    const [first] = countFunnel(await store.list());
    expect(first).toEqual({ type: "room_created", rooms: 1, roomsWithEvent: 1 });
  });

  it("parseRange: 날짜만 쓴 to 는 그날까지 포함", () => {
    expect(parseRange({ from: "2026-12-01", to: "2026-12-01" })).toEqual({
      from: new Date("2026-12-01T00:00:00.000Z"),
      to: new Date("2026-12-02T00:00:00.000Z"),
    });
    expect(parseRange({ to: "2026-12-01T09:00:00+09:00" })).toEqual({ from: undefined, to: new Date("2026-12-01T00:00:00.000Z") });
    expect(parseRange({})).toEqual({ from: undefined, to: undefined });
  });
});

describe("README 퍼널 SQL", () => {
  it("README.md 의 SQL 이 FUNNEL_SQL 과 같다 (발표 자료가 실제 계산과 어긋나지 않게)", async () => {
    const { readFileSync } = await import("node:fs");
    const { FUNNEL_SQL } = await import("../src/events.prisma.js");
    const readme = readFileSync(join(FIXTURES_DIR, "..", "..", "..", "services", "api", "README.md"), "utf8").replace(/\r\n/g, "\n");
    expect(readme).toContain("```sql\n" + FUNNEL_SQL + "\n```");
  });
});
