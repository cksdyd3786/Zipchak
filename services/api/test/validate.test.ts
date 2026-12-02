// M4-2 배치 검사 API — POST /layouts/:layoutId/validate (엔진 POST /v1/layouts:validate 프록시). 가짜 엔진.
// 방 찾기는 추천(POST /rooms/:roomId/recommend)과 같다: 템플릿은 인증 없이, 저장된 방은 Bearer 주인만, 그 밖은 404.
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { unavailable, type EngineClient } from "../src/engine.js";
import { FIXTURES_DIR, readJsonFile } from "../src/paths.js";
import { MemoryStore } from "../src/store.js";
import { startServer, type TestServer } from "./helpers.js";
import { describeStores, openStore, type OpenedStore } from "./stores.js";

type Json = Record<string, any>;

const TEMPLATE_ROOM_ID = "room_01J0TEMPLATE04PYSTUDIO00";
const roomSample = readJsonFile(join(FIXTURES_DIR, "room.sample.json")) as Json;
const layoutSample = readJsonFile(join(FIXTURES_DIR, "layout.sample.json")) as Json;
const { roomId: _r, ownerId: _o, createdAt: _c, updatedAt: _u, ...roomCreate } = roomSample;
const { layoutId: _l, roomId: _lr, version: _v, createdAt: _lc, updatedAt: _lu, ...layoutCreate } = layoutSample;

/** 침대(inst_bed_01)가 x=2600 이면 문 회전 반경 위반, 그 밖은 위반 없음 */
const engineCalls: { path: string; body: Json }[] = [];
const fakeEngine: EngineClient = {
  get: async () => ({}),
  post: async (path, body) => {
    const b = body as Json;
    engineCalls.push({ path, body: b });
    const bed = b.layout.placements.find((p: Json) => p.instanceId === "inst_bed_01");
    const violations = bed?.position.x === 2600 ? [{ code: "DOOR_SWING", instanceId: "inst_bed_01", message: "문이 열리는 자리" }] : [];
    return { violations, analysis: { ...layoutSample.analysis, score: violations.length ? 40 : 90, violations } };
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
/** 200 이지만 ValidateResult 모양이 아닌 응답 */
const brokenEngine: EngineClient = {
  get: async () => ({}),
  post: async () => ({ violations: [{ code: "NOPE", instanceId: "inst_bed_01" }], analysis: null }),
};

const moveBed = (layout: Json, x: number): Json => ({
  ...layout,
  placements: layout.placements.map((p: Json) => (p.instanceId === "inst_bed_01" ? { ...p, position: { ...p.position, x } } : p)),
});

describeStores("M4-2 배치 검사", (kind) => {
  let api: TestServer;
  let deadApi: TestServer;
  let brokenApi: TestServer;
  let db: OpenedStore;

  beforeAll(async () => {
    db = await openStore(kind);
    api = await startServer(createApp({ config: loadConfig({}), store: db.store, engine: fakeEngine }));
    deadApi = await startServer(createApp({ config: loadConfig({}), store: new MemoryStore(), engine: deadEngine }));
    brokenApi = await startServer(createApp({ config: loadConfig({}), store: new MemoryStore(), engine: brokenEngine }));
  });
  afterAll(async () => {
    await Promise.all([api, deadApi, brokenApi].map((s) => s?.close()));
    await db?.close();
  });

  const call = async (method: string, path: string, { token, body, server = api }: { token?: string; body?: unknown; server?: TestServer } = {}) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await fetch(server.url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  };

  const check = (layout: Json, opts: { token?: string; server?: TestServer; layoutId?: string } = {}) =>
    call("POST", `/layouts/${opts.layoutId ?? layout.layoutId}/validate`, { ...opts, body: layout });

  /** 저장 안 된 추천 배치안처럼 — 템플릿 방 기준 */
  const templateLayout = (): Json => ({ ...layoutSample, roomId: TEMPLATE_ROOM_ID });

  /** alice 의 저장된 방 + 배치안 */
  const savedLayout = async (token = "alice") => {
    const room = (await call("POST", "/rooms", { token, body: roomCreate })).body;
    const layout = (await call("POST", `/rooms/${room.roomId}/layouts`, { token, body: layoutCreate })).body;
    return layout as Json;
  };

  it("템플릿 방은 토큰 없이 200 — 엔진 결과 { violations, analysis } 를 그대로", async () => {
    const before = engineCalls.length;
    const ok = await check(templateLayout());
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ violations: [], analysis: expect.objectContaining({ score: 90, violations: [] }) });

    const bad = await check(moveBed(templateLayout(), 2600));
    expect(bad.status).toBe(200);
    expect(bad.body.violations).toEqual([{ code: "DOOR_SWING", instanceId: "inst_bed_01", message: "문이 열리는 자리" }]);
    expect(bad.body.analysis.score).toBe(40);

    // 엔진에는 { room, layout, catalog } — 방은 템플릿, catalog 는 배치안이 쓰는 상품만
    const last = engineCalls.at(-1)!;
    expect(engineCalls.length).toBe(before + 2);
    expect(last.path).toBe("/v1/layouts:validate");
    expect(last.body.room.roomId).toBe(TEMPLATE_ROOM_ID);
    expect(last.body.layout.placements.find((p: Json) => p.instanceId === "inst_bed_01").position.x).toBe(2600);
    const used = new Set(templateLayout().placements.map((p: Json) => p.catalogItemId).filter(Boolean));
    expect(Array.isArray(last.body.catalog)).toBe(true);
    for (const item of last.body.catalog) expect(used.has(item.itemId)).toBe(true);
  });

  it("저장된 방은 주인(Bearer) 200, 토큰 없이 404, 남의 방 404", async () => {
    const layout = await savedLayout("alice");
    const ok = await check(layout, { token: "alice" });
    expect(ok.status).toBe(200);
    expect(engineCalls.at(-1)!.body.room.roomId).toBe(layout.roomId);

    const anon = await check(layout);
    expect(anon.status).toBe(404);
    expect(anon.body.error.code).toBe("NOT_FOUND");
    expect((await check(layout, { token: "bob" })).status).toBe(404);
    expect((await check({ ...layout, roomId: "room_01J0NOSUCHROOM00000000000" }, { token: "alice" })).status).toBe(404);
  });

  it("호출해도 저장된 배치안의 version·내용은 그대로", async () => {
    const layout = await savedLayout("alice");
    const before = (await call("GET", `/layouts/${layout.layoutId}`, { token: "alice" })).body;
    expect((await check({ ...moveBed(layout, 2600), version: layout.version + 5 }, { token: "alice" })).status).toBe(200);
    const after = (await call("GET", `/layouts/${layout.layoutId}`, { token: "alice" })).body;
    expect(after).toEqual(before);
  });

  it("본문이 FurnitureLayout 이 아니면 400 VALIDATION_FAILED (엔진은 부르지 않는다)", async () => {
    const before = engineCalls.length;
    const { placements: _p, ...noPlacements } = templateLayout();
    const res = await check(noPlacements);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(res.body.error.details.errors.length).toBeGreaterThan(0);
    expect((await call("POST", `/layouts/${layoutSample.layoutId}/validate`, { body: [1, 2] })).status).toBe(400);
    expect(engineCalls.length).toBe(before);
  });

  it("경로 layoutId 와 본문 layoutId 가 다르면 400", async () => {
    const res = await check(templateLayout(), { layoutId: "lay_01J0OTHERLAYOUT0000000000" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
  });

  it("엔진이 죽으면 502 ENGINE_UNAVAILABLE, 엔진 응답이 ValidateResult 가 아니면 502", async () => {
    const dead = await check(templateLayout(), { server: deadApi });
    expect(dead.status).toBe(502);
    expect(dead.body.error.code).toBe("ENGINE_UNAVAILABLE");
    const broken = await check(templateLayout(), { server: brokenApi });
    expect(broken.status).toBe(502);
    expect(broken.body.error.code).toBe("ENGINE_UNAVAILABLE");
  });
});
