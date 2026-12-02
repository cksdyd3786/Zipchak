// DB 주소 도우미 (M0-2) — 특히 테스트 DB 가 개발 DB 와 같으면 테이블을 비우기 전에 실패하는지.
import { describe, expect, it } from "vitest";
import { assertSafeTestDatabase, describeDatabase, sameDatabase, withTimeouts } from "../src/dbUrl.js";
// scripts/prisma.mjs (Prisma CLI 감싸기)
import { prismaEnv } from "../scripts/prisma.mjs";

// 가짜 Neon 주소 (실제 값 아님)
const DEV_POOLED = "postgresql://app:pw1@ep-dev-123-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
const DEV_DIRECT = "postgresql://app:pw1@ep-dev-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
const TEST_DIRECT = "postgresql://app:pw2@ep-test-456.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";

describe("sameDatabase", () => {
  it("같은 Neon 브랜치의 pooled·direct 는 같은 DB, 다른 브랜치(ep-…)는 다른 DB", () => {
    expect(sameDatabase(DEV_POOLED, DEV_DIRECT)).toBe(true);
    expect(sameDatabase(DEV_DIRECT, TEST_DIRECT)).toBe(false);
  });

  it("사용자·비밀번호·옵션은 무시하고, DB 이름·포트가 다르면 다른 DB", () => {
    expect(sameDatabase("postgresql://a:b@localhost:5432/zipchak", "postgresql://c:d@LOCALHOST/zipchak?schema=public")).toBe(true);
    expect(sameDatabase("postgresql://a@localhost/zipchak", "postgresql://a@localhost/zipchak_test")).toBe(false);
    expect(sameDatabase("postgresql://a@localhost:5432/z", "postgresql://a@localhost:5433/z")).toBe(false);
  });

  it("options=endpoint=… 로 브랜치를 고르면 그 값도 본다", () => {
    const a = "postgresql://u@db.neon.tech/neondb?options=endpoint%3Dep-dev-123";
    const b = "postgresql://u@db.neon.tech/neondb?options=endpoint%3Dep-test-456";
    expect(sameDatabase(a, b)).toBe(false);
    expect(sameDatabase(a, "postgresql://u@db.neon.tech/neondb?options=endpoint%3Dep-dev-123-pooler")).toBe(true);
  });
});

describe("assertSafeTestDatabase (테스트 DB 안전장치)", () => {
  it("TEST_DATABASE_URL 이 개발 DB(DATABASE_URL·DIRECT_URL)와 같으면 실패한다", () => {
    expect(() => assertSafeTestDatabase(DEV_DIRECT, { DATABASE_URL: DEV_POOLED, DIRECT_URL: DEV_DIRECT })).toThrow(/DATABASE_URL/);
    expect(() => assertSafeTestDatabase(DEV_POOLED, { DATABASE_URL: undefined, DIRECT_URL: DEV_DIRECT })).toThrow(/DIRECT_URL/);
    expect(() => assertSafeTestDatabase("postgresql://u:p@localhost/zipchak", { DATABASE_URL: "postgresql://x:y@localhost:5432/zipchak" })).toThrow();
  });

  it("다른 브랜치·다른 DB 면 통과, 개발 DB 가 비어 있어도 통과", () => {
    expect(() => assertSafeTestDatabase(TEST_DIRECT, { DATABASE_URL: DEV_POOLED, DIRECT_URL: DEV_DIRECT })).not.toThrow();
    expect(() => assertSafeTestDatabase(TEST_DIRECT, {})).not.toThrow();
  });

  it("에러 메시지에 비밀번호를 넣지 않는다", () => {
    try {
      assertSafeTestDatabase(DEV_DIRECT, { DATABASE_URL: DEV_POOLED });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain("pw1");
      expect((e as Error).message).toContain("ep-dev-123.ap-southeast-1.aws.neon.tech/neondb");
    }
  });
});

describe("withTimeouts · describeDatabase", () => {
  it("connect_timeout·pool_timeout 이 없으면 붙이고, 있으면 그대로", () => {
    const u = new URL(withTimeouts(DEV_POOLED));
    expect(u.searchParams.get("connect_timeout")).toBe("30");
    expect(u.searchParams.get("pool_timeout")).toBe("30");
    expect(u.searchParams.get("sslmode")).toBe("require");
    expect(new URL(withTimeouts(`${DEV_POOLED}&connect_timeout=5`)).searchParams.get("connect_timeout")).toBe("5");
  });

  it("describeDatabase 는 호스트/DB 만 (비밀번호 없음)", () => {
    expect(describeDatabase(DEV_POOLED)).toBe("ep-dev-123.ap-southeast-1.aws.neon.tech/neondb");
  });
});

describe("scripts/prisma.mjs prismaEnv", () => {
  it("DIRECT_URL 이 없으면 DATABASE_URL 로 채운다 (Docker 한 주소)", () => {
    const env = prismaEnv({ DATABASE_URL: "postgresql://z:z@localhost:5432/zipchak" });
    expect(sameDatabase(env.DIRECT_URL!, "postgresql://z:z@localhost:5432/zipchak")).toBe(true);
    expect(new URL(env.DIRECT_URL!).searchParams.get("connect_timeout")).toBe("30");
  });

  it("DIRECT_URL 이 있으면 그 값 (Neon direct)", () => {
    const env = prismaEnv({ DATABASE_URL: DEV_POOLED, DIRECT_URL: DEV_DIRECT });
    expect(new URL(env.DIRECT_URL!).hostname).toBe("ep-dev-123.ap-southeast-1.aws.neon.tech");
    expect(new URL(env.DATABASE_URL!).hostname).toBe("ep-dev-123-pooler.ap-southeast-1.aws.neon.tech");
  });
});
