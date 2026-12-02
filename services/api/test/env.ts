// 테스트용 DB 주소 읽기 (M0-2). 셸 환경변수가 먼저, 없으면 services/api/.env.
// process.env 에는 넣지 않는다 — 다른 테스트가 loadConfig() 로 읽는 값에 섞이지 않게.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const ENV_FILE = join(dirname(fileURLToPath(import.meta.url)), "..", ".env");

export interface DbEnv {
  /** Prisma 테스트 전용 DB (Neon test 브랜치 direct 주소). 없으면 Prisma 테스트는 skip */
  TEST_DATABASE_URL?: string;
  /** 개발 DB — 테스트 DB 와 같으면 안 된다 (assertSafeTestDatabase) */
  DATABASE_URL?: string;
  DIRECT_URL?: string;
}

export function readDbEnv(): DbEnv {
  const file = existsSync(ENV_FILE) ? (parseEnv(readFileSync(ENV_FILE, "utf8")) as Record<string, string | undefined>) : {};
  const pick = (key: keyof DbEnv) => process.env[key] || file[key] || undefined;
  return { TEST_DATABASE_URL: pick("TEST_DATABASE_URL"), DATABASE_URL: pick("DATABASE_URL"), DIRECT_URL: pick("DIRECT_URL") };
}
