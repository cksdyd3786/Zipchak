// npm run db:seed — packages/schema/fixtures/catalog*.json(*.sample.json 제외) → catalog_items (M3-1).
//
//   1. 파일을 모두 읽어 MarketFurnitureItem 으로 검증한다. 틀린 항목이 하나라도 있으면 어느 파일의 몇 번째인지 찍고 exit 1 (DB 는 건드리지 않는다).
//   2. DATABASE_URL 의 catalog_items 를 파일과 똑같이 맞춘다 (seedCatalog: upsert + 파일에 없는 항목 삭제, 트랜잭션 하나).
// 몇 번을 돌려도 결과가 같다. 주소 값(호스트 포함)은 출력하지 않는다.
//
// 옵션: --dir <폴더>  카탈로그 파일을 읽을 폴더 (기본 packages/schema/fixtures)
import { resolve } from "node:path";
import { catalogFiles, loadCatalog } from "./catalog.js";
import { withTimeouts } from "./dbUrl.js";

function parseArgs(argv: string[]): { dir?: string } {
  const i = argv.indexOf("--dir");
  if (i === -1) return {};
  const dir = argv[i + 1];
  if (!dir) throw new Error("--dir 다음에 폴더를 적으세요");
  return { dir: resolve(dir) };
}

async function main(): Promise<number> {
  try {
    process.loadEnvFile();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const { dir } = parseArgs(process.argv.slice(2));

  const files = catalogFiles(dir);
  let items;
  try {
    items = loadCatalog(files);
  } catch (err) {
    console.error(`[seed] 검증 실패 — DB 는 건드리지 않았습니다.\n${(err as Error).message}`);
    return 1;
  }
  console.log(`[seed] 검증 통과: 파일 ${files.length}개, 항목 ${items.length}개`);

  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("[seed] DATABASE_URL 이 없습니다. services/api/.env 를 확인하세요 (.env.example 참고).");
    return 1;
  }
  const { PrismaClient } = await import("@prisma/client");
  const { seedCatalog } = await import("./catalog.prisma.js");
  const prisma = new PrismaClient({ datasourceUrl: withTimeouts(url) });
  try {
    const r = await seedCatalog(prisma, items);
    console.log(`[seed] DATABASE_URL 의 catalog_items: upsert ${r.upserted}개, 삭제 ${r.deleted}개 → 현재 ${r.total}개`);
    return 0;
  } catch (err) {
    console.error(`[seed] DATABASE_URL 적재 실패: ${(err as Error).message}`);
    console.error("[seed] catalog_items 테이블이 없다면 npm run db:deploy 로 마이그레이션을 먼저 적용하세요.");
    return 1;
  } finally {
    await prisma.$disconnect();
  }
}

process.exitCode = await main();
