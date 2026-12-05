// 컨테이너 시작 (Dockerfile CMD). DATABASE_URL 이 있으면 prisma migrate deploy → 서버(dist/index.js).
//
// - 마이그레이션은 DIRECT_URL(Neon direct 주소)로 돈다. 없으면 DATABASE_URL (scripts/prisma.mjs).
// - 마이그레이션이 실패하면 서버를 띄우지 않는다 (호스팅이 배포 실패로 표시하게).
// - DATABASE_URL 이 없으면 메모리 저장소로 뜬다 (마이그레이션 건너뜀).
// - 시드(npm run db:seed / node dist/seed.js)는 여기서 돌리지 않는다 — README "프로덕션 배포" 참고.
// 주소 값은 출력하지 않는다.
import { runPrisma } from "./prisma.mjs";

if (process.env.DATABASE_URL) {
  console.log("[start] prisma migrate deploy");
  const { status } = runPrisma(["migrate", "deploy"]);
  if (status !== 0) {
    console.error(`[start] 마이그레이션 실패 (exit ${status}) — 서버를 띄우지 않습니다`);
    process.exit(status);
  }
} else {
  console.warn("[start] DATABASE_URL 이 없어 마이그레이션을 건너뜁니다 (메모리 저장소)");
}

// 컨테이너 PID 1 은 기본 시그널 처리가 없다 → 배포 교체(SIGTERM) 때 바로 끝낸다
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));

await import("../dist/index.js");
