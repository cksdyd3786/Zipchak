// M0-1 이메일 로그인 + JWT 검증. 메모리 사용자 저장소(DATABASE_URL 없음).
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import jwt from "jsonwebtoken";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { MemoryStore } from "../src/store.js";
import { MemoryUserStore } from "../src/users.js";
import { startServer, type TestServer } from "./helpers.js";

const SECRET = "test-secret";
const USER_ID = /^user_[0-9A-HJKMNP-TV-Z]{26}$/;

const start = (allowDemo: boolean) =>
  startServer(
    createApp({
      config: loadConfig({ JWT_SECRET: SECRET, ALLOW_DEMO_AUTH: String(allowDemo) }),
      store: new MemoryStore(),
      users: new MemoryUserStore(),
    }),
  );

let demoOff: TestServer;
let demoOn: TestServer;
beforeAll(async () => {
  [demoOff, demoOn] = await Promise.all([start(false), start(true)]);
});
afterAll(async () => {
  await Promise.all([demoOff.close(), demoOn.close()]);
});

const login = async (server: TestServer, body: unknown) => {
  const res = await fetch(`${server.url}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

const listRooms = async (server: TestServer, token: string) => {
  const res = await fetch(`${server.url}/rooms`, { headers: { authorization: `Bearer ${token}` } });
  return { status: res.status, body: await res.json() };
};

describe("POST /auth/login", () => {
  it("처음 보는 이메일 → 가입 후 로그인 200 { accessToken, user }", async () => {
    const res = await login(demoOff, { email: "new@example.ac.kr", password: "password1234" });
    expect(res.status).toBe(200);
    expect(typeof res.body.accessToken).toBe("string");
    expect(res.body.user).toEqual({ userId: expect.stringMatching(USER_ID), displayName: "new", email: "new@example.ac.kr" });
    expect(JSON.stringify(res.body)).not.toContain("password");
  });

  it("같은 이메일 재로그인 → 200, 같은 userId (대소문자 무시)", async () => {
    const first = await login(demoOff, { email: "again@example.ac.kr", password: "password1234" });
    const second = await login(demoOff, { email: "Again@Example.ac.kr", password: "password1234" });
    expect(second.status).toBe(200);
    expect(second.body.user.userId).toBe(first.body.user.userId);
  });

  it("비밀번호 틀림 → 401 INVALID_CREDENTIALS", async () => {
    await login(demoOff, { email: "wrong@example.ac.kr", password: "password1234" });
    const res = await login(demoOff, { email: "wrong@example.ac.kr", password: "password9999" });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it.each([
    ["이메일 형식 오류", { email: "not-an-email", password: "password1234" }],
    ["비밀번호 8자 미만", { email: "short@example.ac.kr", password: "short" }],
    ["필드 없음", { email: "x@example.ac.kr" }],
    ["모르는 필드", { email: "x@example.ac.kr", password: "password1234", extra: 1 }],
    ["카카오(미구현)", { provider: "kakao", code: "abc" }],
  ])("%s → 400 VALIDATION_FAILED", async (_name, body) => {
    const res = await login(demoOff, body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    expect(Array.isArray(res.body.error.details.errors)).toBe(true);
  });
});

describe("JWT 검증 (requireUser)", () => {
  it("발급받은 JWT 로 GET /rooms → 200", async () => {
    const { body } = await login(demoOff, { email: "jwt@example.ac.kr", password: "password1234" });
    const res = await listRooms(demoOff, body.accessToken);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("데모 꺼짐: Bearer demo → 401", async () => {
    const res = await listRooms(demoOff, "demo");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("데모 켜짐: Bearer demo → 200", async () => {
    expect((await listRooms(demoOn, "demo")).status).toBe(200);
  });

  it("데모 켜짐: 실제 사용자 ID 모양 토큰(사칭) → 401, user_demo → 200", async () => {
    const { body } = await login(demoOn, { email: "owner@example.ac.kr", password: "password1234" });
    const res = await listRooms(demoOn, body.user.userId);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
    expect((await listRooms(demoOn, "user_01HX0000000000000000000000")).status).toBe(401);
    expect((await listRooms(demoOn, "user_demo")).status).toBe(200);
  });

  it("데모 꺼짐: 변조된 JWT → 401", async () => {
    const { body } = await login(demoOff, { email: "tamper@example.ac.kr", password: "password1234" });
    const [h, p, s] = (body.accessToken as string).split(".");
    const tampered = `${h}.${p}.${s.slice(0, -2)}${s.endsWith("AA") ? "BB" : "AA"}`;
    expect((await listRooms(demoOff, tampered)).status).toBe(401);
    const otherKey = jwt.sign({ sub: "user_01HX0000000000000000000000" }, "other-secret", { algorithm: "HS256" });
    expect((await listRooms(demoOff, otherKey)).status).toBe(401);
  });

  it("데모 꺼짐: 만료된 JWT → 401", async () => {
    const expired = jwt.sign({ sub: "user_01HX0000000000000000000000", name: "x" }, SECRET, {
      algorithm: "HS256",
      expiresIn: -10,
    });
    expect((await listRooms(demoOff, expired)).status).toBe(401);
  });
});

describe("설정", () => {
  it("production 인데 JWT_SECRET 없으면 실패", () => {
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(/JWT_SECRET/);
  });
  it(".env.example 을 그대로 넣어도 databaseUrl 없음 (Docker 없는 PC 에서도 뜬다)", () => {
    const env = parseEnv(readFileSync(new URL("../.env.example", import.meta.url), "utf8"));
    expect(env).toHaveProperty("DATABASE_URL", "");
    expect(loadConfig(env)).not.toHaveProperty("databaseUrl");
  });
  it("ALLOW_DEMO_AUTH 기본값: production=false, 그 밖=true", () => {
    expect(loadConfig({ NODE_ENV: "production", JWT_SECRET: "s" }).allowDemoAuth).toBe(false);
    expect(loadConfig({ JWT_SECRET: "s" }).allowDemoAuth).toBe(true);
    expect(loadConfig({ JWT_SECRET: "s" }).jwtExpiresIn).toBe("7d");
  });
});
