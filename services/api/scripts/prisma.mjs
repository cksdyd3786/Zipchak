// Prisma CLI 감싸기 (M0-2). npm run db:migrate / db:deploy / db:studio 가 이걸 거친다.
//
// - services/api/.env 를 읽는다 (셸에 이미 있는 값이 이긴다).
// - schema.prisma 의 directUrl = env("DIRECT_URL") 이 비어 있으면 Prisma 가 멈추므로, DIRECT_URL 이 없으면 DATABASE_URL 로 채운다
//   (로컬 Docker 처럼 주소가 하나일 때). Neon 은 DIRECT_URL 에 direct 주소를 넣는다 — 마이그레이션은 pooled 주소로 돌리면 안 된다.
// - Neon 이 쉬다가 깨어나는 시간을 생각해 connect_timeout 이 없으면 30초로 붙인다.
// 주소 값은 출력하지 않는다.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const API_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

/** 주소에 connect_timeout 이 없으면 붙인다 */
export function withConnectTimeout(url, seconds = 30) {
  if (!url) return url;
  const u = new URL(url);
  if (!u.searchParams.has("connect_timeout")) u.searchParams.set("connect_timeout", String(seconds));
  return u.toString();
}

/** Prisma CLI 에 넘길 환경변수: DIRECT_URL 이 없으면 DATABASE_URL */
export function prismaEnv(env) {
  const databaseUrl = env.DATABASE_URL;
  const directUrl = env.DIRECT_URL || databaseUrl;
  return {
    ...env,
    ...(databaseUrl ? { DATABASE_URL: withConnectTimeout(databaseUrl) } : {}),
    ...(directUrl ? { DIRECT_URL: withConnectTimeout(directUrl) } : {}),
  };
}

/** prisma <args> 를 이 폴더에서 돌린다. 종료 코드를 돌려준다 */
export function runPrisma(args, env = process.env, { quiet = false } = {}) {
  const cli = createRequire(join(API_DIR, "package.json")).resolve("prisma/build/index.js");
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: API_DIR,
    env: prismaEnv(env),
    stdio: quiet ? "pipe" : "inherit",
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  return { status: result.status ?? 1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  const envFile = join(API_DIR, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  if (!process.env.DATABASE_URL && !process.env.DIRECT_URL) {
    console.error("[prisma] DATABASE_URL 이 없습니다. services/api/.env 를 확인하세요 (.env.example 참고).");
    process.exit(1);
  }
  process.exit(runPrisma(process.argv.slice(2)).status);
}
