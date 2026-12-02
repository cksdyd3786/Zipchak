// M5-1 초대 링크·QR (API 쪽). 메모리 저장소 + 데모 Bearer 인증(ALLOW_DEMO_AUTH 기본 true) + 게스트 X-Invite-Token.
import { join } from "node:path";
import QRCode from "qrcode";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { FIXTURES_DIR, readJsonFile } from "../src/paths.js";
import type { Store } from "../src/store.js";
import { startServer, type TestServer } from "./helpers.js";
import { describeStores, openStore, type OpenedStore } from "./stores.js";

type Json = Record<string, unknown>;

const roomSample = readJsonFile(join(FIXTURES_DIR, "room.sample.json")) as Json;
const layoutSample = readJsonFile(join(FIXTURES_DIR, "layout.sample.json")) as Json;
const { roomId: _r, ownerId: _o, createdAt: _c, updatedAt: _u, ...roomCreate } = roomSample;
const { layoutId: _l, roomId: _lr, version: _v, createdAt: _lc, updatedAt: _lu, ...layoutCreate } = layoutSample;

const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const WEEK = 604800;
const WEB = "https://web.zipchak.test";

describeStores("M5-1 초대", (kind) => {
  let server: TestServer;
  let db: OpenedStore;
  let store: Store;
  beforeAll(async () => {
    db = await openStore(kind);
    store = db.store;
    server = await startServer(createApp({ config: loadConfig({ PUBLIC_WEB_URL: `${WEB}/` }), store }));
  });
  afterAll(async () => {
    await server?.close();
    await db?.close();
  });

  interface CallOptions {
    token?: string;
    invite?: string;
    body?: unknown;
  }

  const call = async (method: string, path: string, { token, invite, body }: CallOptions = {}) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    if (invite) headers["x-invite-token"] = invite;
    const res = await fetch(server.url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  };

  /** 방 하나 + 배치안 하나를 만든다 */
  const setupRoom = async (token = "alice") => {
    const room = (await call("POST", "/rooms", { token, body: roomCreate })).body;
    const layout = (await call("POST", `/rooms/${room.roomId}/layouts`, { token, body: layoutCreate })).body;
    return { roomId: room.roomId as string, layoutId: layout.layoutId as string };
  };

  const createInvite = (roomId: string, body: unknown = { permission: "view" }, token = "alice") =>
    call("POST", `/rooms/${roomId}/invites`, { token, body });

  /** 이미 만료된 초대를 저장소에 바로 넣는다. 토큰은 호출마다 새로 (DB 는 invite_token 기본키라 같은 값을 두 번 넣으면 거부) */
  let expiredSeq = 0;
  const insertExpiredInvite = async (roomId: string, layoutId: string) => {
    const inviteToken = `inv_01J0EXPIRED${String(++expiredSeq).padStart(14, "0")}`;
    await store.createInvite({
      inviteToken,
      roomId,
      layoutId,
      permission: "view",
      createdBy: "user_alice",
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-01T00:01:00.000Z",
    });
    return inviteToken;
  };

  describe("POST /rooms/:roomId/invites", () => {
    it("201 { inviteToken, url, qrPngUrl, expiresAt } — 기본 만료 7일", async () => {
      const { roomId } = await setupRoom();
      const before = Date.now();
      const { status, body } = await createInvite(roomId, { permission: "postit" });
      const after = Date.now();

      expect(status).toBe(201);
      expect(Object.keys(body).sort()).toEqual(["expiresAt", "inviteToken", "qrPngUrl", "url"]);
      expect(body.inviteToken).toMatch(/^inv_/);
      expect(body.inviteToken.slice(4)).toMatch(ULID);
      expect(body.url).toBe(`${WEB}/v/${body.inviteToken}`);
      expect(body.qrPngUrl).toBe(`${server.url}/invites/${body.inviteToken}/qr.png`);
      expect(new Date(body.expiresAt).toISOString()).toBe(body.expiresAt);
      const expires = Date.parse(body.expiresAt);
      expect(expires).toBeGreaterThanOrEqual(before + WEEK * 1000);
      expect(expires).toBeLessThanOrEqual(after + WEEK * 1000);
    });

    it("expiresIn(초)을 반영한다 — 최소 60", async () => {
      const { roomId } = await setupRoom();
      const before = Date.now();
      const { status, body } = await createInvite(roomId, { permission: "view", expiresIn: 60 });
      expect(status).toBe(201);
      const expires = Date.parse(body.expiresAt);
      expect(expires).toBeGreaterThanOrEqual(before + 60_000);
      expect(expires).toBeLessThanOrEqual(Date.now() + 60_000);
    });

    it.each([
      ["permission 없음", {}],
      ["permission 틀림", { permission: "edit" }],
      ["expiresIn 60 미만", { permission: "view", expiresIn: 59 }],
      ["expiresIn 정수 아님", { permission: "view", expiresIn: 60.5 }],
      ["expiresIn 문자열", { permission: "view", expiresIn: "3600" }],
      ["expiresIn 너무 큼", { permission: "view", expiresIn: 1e16 }],
      ["모르는 필드 (layoutId 는 받지 않는다)", { permission: "view", layoutId: "lay_x" }],
      ["객체 아님", ["view"]],
    ])("%s → 400 VALIDATION_FAILED", async (_name, body) => {
      const { roomId } = await setupRoom();
      const res = await createInvite(roomId, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_FAILED");
      expect(res.body.error.details.errors.length).toBeGreaterThan(0);
    });

    it("토큰 없음 → 401", async () => {
      const { roomId } = await setupRoom();
      const res = await call("POST", `/rooms/${roomId}/invites`, { body: { permission: "view" } });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHORIZED");
    });

    it("남의 방 초대 생성 → 404 (조회 규칙과 같게, 방이 있는지 알리지 않는다)", async () => {
      const { roomId } = await setupRoom("alice");
      const res = await createInvite(roomId, { permission: "view" }, "mallory");
      expect(res.status).toBe(404);
      expect(res.body.error).toMatchObject({ code: "NOT_FOUND", details: { roomId } });
      const missing = await createInvite("room_01J0NOPE000000000000000000");
      expect(missing.status).toBe(404);
    });

    it("배치안이 없는 방 → 404", async () => {
      const room = (await call("POST", "/rooms", { token: "alice", body: roomCreate })).body;
      const res = await createInvite(room.roomId);
      expect(res.status).toBe(404);
      expect(res.body.error).toMatchObject({ code: "NOT_FOUND", details: { roomId: room.roomId } });
    });

    it("layoutId 는 만들 때의 최신 배치안(updatedAt)으로 고정된다", async () => {
      const { roomId, layoutId: first } = await setupRoom();
      const second = (await call("POST", `/rooms/${roomId}/layouts`, { token: "alice", body: layoutCreate })).body;
      // 첫 배치안을 고쳐서 updatedAt 을 가장 최근으로
      await new Promise((r) => setTimeout(r, 5));
      const firstLayout = (await call("GET", `/layouts/${first}`, { token: "alice" })).body;
      expect((await call("PUT", `/layouts/${first}`, { token: "alice", body: firstLayout })).status).toBe(200);

      const invite = (await createInvite(roomId)).body;
      expect((await call("GET", `/invites/${invite.inviteToken}`)).body.layoutId).toBe(first);

      // 초대를 만든 뒤 다른 배치안이 최신이 되어도 그 초대의 layoutId 는 그대로
      await new Promise((r) => setTimeout(r, 5));
      expect((await call("PUT", `/layouts/${second.layoutId}`, { token: "alice", body: second })).status).toBe(200);
      expect((await call("GET", `/invites/${invite.inviteToken}`)).body.layoutId).toBe(first);
    });
  });

  describe("GET /invites/:inviteToken (인증 없음)", () => {
    it("생성 → 조회 성공: { roomId, layoutId, permission, guestId }", async () => {
      const { roomId, layoutId } = await setupRoom();
      const { inviteToken } = (await createInvite(roomId, { permission: "postit" })).body;

      const { status, body } = await call("GET", `/invites/${inviteToken}`);
      expect(status).toBe(200);
      expect(Object.keys(body).sort()).toEqual(["guestId", "layoutId", "permission", "roomId"]);
      expect(body).toMatchObject({ roomId, layoutId, permission: "postit" });
      expect(body.guestId).toMatch(/^guest_/);
      expect(body.guestId.slice(6)).toMatch(ULID);

      // 링크를 여는 사람마다 새 게스트
      const again = await call("GET", `/invites/${inviteToken}`);
      expect(again.body.guestId).not.toBe(body.guestId);
    });

    it("만료 → 410 EXPIRED_INVITE", async () => {
      const { roomId, layoutId } = await setupRoom();
      const token = await insertExpiredInvite(roomId, layoutId);
      const res = await call("GET", `/invites/${token}`);
      expect(res.status).toBe(410);
      expect(res.body.error.code).toBe("EXPIRED_INVITE");
    });

    it("없는 토큰 → 404", async () => {
      const res = await call("GET", "/invites/inv_01J0NOPE000000000000000000");
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    });
  });

  describe("GET /invites/:inviteToken/qr.png", () => {
    it("초대 url 을 담은 PNG", async () => {
      const { roomId } = await setupRoom();
      const invite = (await createInvite(roomId)).body;
      const res = await fetch(invite.qrPngUrl);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      const png = Buffer.from(await res.arrayBuffer());
      expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      // 같은 옵션으로 만든 QR 과 바이트가 같다 = url 을 담고 있다
      expect(png).toEqual(await QRCode.toBuffer(invite.url, { type: "png", margin: 2, width: 512 }));
    });

    it("만료 410 · 없으면 404", async () => {
      const { roomId, layoutId } = await setupRoom();
      const expired = await insertExpiredInvite(roomId, layoutId);
      expect((await call("GET", `/invites/${expired}/qr.png`)).status).toBe(410);
      expect((await call("GET", "/invites/inv_01J0NOPE000000000000000000/qr.png")).status).toBe(404);
    });

    it("PUBLIC_API_URL 이 있으면 qrPngUrl 앞부분으로 쓴다", async () => {
      const other = await startServer(
        createApp({ config: loadConfig({ PUBLIC_API_URL: "https://api.zipchak.test/" }), store }),
      );
      try {
        const post = (path: string, body: unknown) =>
          fetch(other.url + path, {
            method: "POST",
            headers: { "content-type": "application/json", authorization: "Bearer alice" },
            body: JSON.stringify(body),
          }).then((r) => r.json());
        const room = await post("/rooms", roomCreate);
        await post(`/rooms/${room.roomId}/layouts`, layoutCreate);
        const invite = await post(`/rooms/${room.roomId}/invites`, { permission: "view" });
        expect(invite.qrPngUrl).toBe(`https://api.zipchak.test/invites/${invite.inviteToken}/qr.png`);
        expect(invite.url).toBe(`http://localhost:5173/v/${invite.inviteToken}`); // PUBLIC_WEB_URL 기본값
      } finally {
        await other.close();
      }
    });
  });

  describe("게스트 X-Invite-Token", () => {
    let roomId: string;
    let layoutId: string;
    let invite: string;
    let otherRoom: { roomId: string; layoutId: string };
    let sameRoomOtherLayout: string;

    beforeAll(async () => {
      ({ roomId, layoutId } = await setupRoom("alice"));
      invite = (await createInvite(roomId)).body.inviteToken;
      sameRoomOtherLayout = (await call("POST", `/rooms/${roomId}/layouts`, { token: "alice", body: layoutCreate })).body.layoutId;
      otherRoom = await setupRoom("alice");
    });

    it("초대의 방·배치안은 읽을 수 있다", async () => {
      const room = await call("GET", `/rooms/${roomId}`, { invite });
      expect(room.status).toBe(200);
      expect(room.body.roomId).toBe(roomId);
      const layout = await call("GET", `/layouts/${layoutId}`, { invite });
      expect(layout.status).toBe(200);
      expect(layout.body.layoutId).toBe(layoutId);
    });

    it("다른 방·배치안 조회 → 404 (같은 방의 다른 배치안도)", async () => {
      for (const path of [
        `/rooms/${otherRoom.roomId}`,
        `/layouts/${otherRoom.layoutId}`,
        `/layouts/${sameRoomOtherLayout}`,
        "/rooms/room_01J0NOPE000000000000000000",
        "/layouts/lay_01J0NOPE000000000000000000",
      ]) {
        const res = await call("GET", path, { invite });
        expect(res.status, path).toBe(404);
        expect(res.body.error.code, path).toBe("NOT_FOUND");
      }
    });

    it("만료된 초대 토큰 → 410 EXPIRED_INVITE", async () => {
      const expired = await insertExpiredInvite(roomId, layoutId);
      for (const path of [`/rooms/${roomId}`, `/layouts/${layoutId}`]) {
        const res = await call("GET", path, { invite: expired });
        expect(res.status, path).toBe(410);
        expect(res.body.error.code, path).toBe("EXPIRED_INVITE");
      }
    });

    it("없는 초대 토큰 → 401 UNAUTHORIZED", async () => {
      const res = await call("GET", `/rooms/${roomId}`, { invite: "inv_01J0NOPE000000000000000000" });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHORIZED");
    });

    it.each([
      ["POST", "/rooms", () => roomCreate],
      ["POST", "/rooms/:roomId/layouts", () => layoutCreate],
      ["PUT", "/layouts/:layoutId", () => ({ ...layoutSample, layoutId: "", roomId: "" })],
      ["POST", "/rooms/:roomId/invites", () => ({ permission: "view" })],
    ] as const)("쓰기 %s %s → 403 FORBIDDEN", async (method, pattern, body) => {
      const path = pattern.replace(":roomId", roomId).replace(":layoutId", layoutId);
      const res = await call(method, path, { invite, body: body() });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN");
      // 아무것도 바뀌지 않았다
      expect((await call("GET", `/layouts/${layoutId}`, { token: "alice" })).body.version).toBe(1);
    });

    it("만료된 토큰으로 쓰기도 403", async () => {
      const expired = await insertExpiredInvite(roomId, layoutId);
      const res = await call("POST", `/rooms/${roomId}/layouts`, { invite: expired, body: layoutCreate });
      expect(res.status).toBe(403);
    });

    it.each(["/rooms", "/rooms/:roomId/layouts"])("주인 전용 읽기 GET %s → 403", async (pattern) => {
      const res = await call("GET", pattern.replace(":roomId", roomId), { invite });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("FORBIDDEN");
    });

    it("Bearer 가 같이 오면 Bearer(주인 규칙)로 판단한다", async () => {
      const owner = await call("GET", `/rooms/${otherRoom.roomId}`, { token: "alice", invite });
      expect(owner.status).toBe(200);
      const stranger = await call("GET", `/rooms/${roomId}`, { token: "mallory", invite });
      expect(stranger.status).toBe(404);
    });
  });
});
