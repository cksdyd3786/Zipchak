// vitest globalSetup (M0-2). TEST_DATABASE_URL 이 있으면 테스트 DB 에 migrate deploy 를 한 번 한다.
// 개발 DB(DATABASE_URL·DIRECT_URL)와 같은 DB 면 아무것도 하지 않고 바로 실패한다 — 테스트가 테이블을 비우기 때문.
import { assertSafeTestDatabase } from "../src/dbUrl.js";
import { runPrisma } from "../scripts/prisma.mjs";
import { readDbEnv } from "./env.js";

export default function setup(): void {
  const env = readDbEnv();
  const url = env.TEST_DATABASE_URL;
  if (!url) {
    console.log("[test] TEST_DATABASE_URL 이 없어 PrismaStore 테스트는 건너뜁니다 (메모리 저장소만).");
    return;
  }
  assertSafeTestDatabase(url, { DATABASE_URL: env.DATABASE_URL, DIRECT_URL: env.DIRECT_URL });

  // 테스트 DB 주소를 DATABASE_URL·DIRECT_URL 둘 다로 넘긴다 (Prisma CLI 는 이미 있는 환경변수를 .env 로 덮어쓰지 않는다)
  const { status, output } = runPrisma(["migrate", "deploy"], { ...process.env, DATABASE_URL: url, DIRECT_URL: url }, { quiet: true });
  if (status !== 0) throw new Error(`테스트 DB migrate deploy 실패 (exit ${status}):\n${output}`);
  console.log("[test] 테스트 DB migrate deploy 완료 — PrismaStore 테스트도 돌립니다.");
}
