// 같은 카탈로그 테스트를 fixture(메모리)·postgres(catalog_items) 둘 다에서 돌린다 (M3-1).
// postgres 는 TEST_DATABASE_URL 이 있을 때만 — 없으면 skip (CI). 테스트 DB 준비(migrate deploy)는 globalSetup.ts.
import type { PrismaClient } from "@prisma/client";
import { describe } from "vitest";
import { MemoryCatalogStore, type CatalogStore } from "../src/catalog.js";
import { assertSafeTestDatabase, withTimeouts } from "../src/dbUrl.js";
import type { MarketFurnitureItem } from "../src/types.js";
import { readDbEnv } from "./env.js";

export type CatalogKind = "fixture" | "postgres";
export const CATALOG_KINDS: CatalogKind[] = ["fixture", "postgres"];

const dbEnv = readDbEnv();
export const hasTestDatabase = Boolean(dbEnv.TEST_DATABASE_URL);

/** title [fixture] / title [postgres] 두 묶음. postgres 쪽은 TEST_DATABASE_URL 이 없으면 skip */
export function describeCatalogs(title: string, body: (kind: CatalogKind) => void): void {
  for (const kind of CATALOG_KINDS) {
    describe.skipIf(kind === "postgres" && !hasTestDatabase)(`${title} [${kind}]`, () => body(kind));
  }
}

/** 테스트 DB 에 붙는다 (개발 DB 와 같으면 던진다). 쓰고 나면 $disconnect */
export async function openTestPrisma(): Promise<PrismaClient> {
  const url = dbEnv.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL 이 없습니다");
  assertSafeTestDatabase(url, { DATABASE_URL: dbEnv.DATABASE_URL, DIRECT_URL: dbEnv.DIRECT_URL });
  const { PrismaClient } = await import("@prisma/client");
  return new PrismaClient({ datasourceUrl: withTimeouts(url) });
}

export function testDatabaseUrl(): string {
  if (!dbEnv.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL 이 없습니다");
  return dbEnv.TEST_DATABASE_URL;
}

export interface OpenedCatalog {
  catalog: CatalogStore;
  close(): Promise<void>;
}

/**
 * items 만 든 카탈로그를 연다. postgres 면 catalog_items 를 비우고 items 를 시드한 뒤 PrismaCatalogStore 로 읽는다
 * (실제 서버처럼 npm run db:seed 와 같은 seedCatalog 를 거친다).
 */
export async function openCatalog(kind: CatalogKind, items: MarketFurnitureItem[]): Promise<OpenedCatalog> {
  if (kind === "fixture") return { catalog: new MemoryCatalogStore(items), close: async () => {} };
  const prisma = await openTestPrisma();
  const { PrismaCatalogStore, seedCatalog } = await import("../src/catalog.prisma.js");
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "catalog_items"');
  await seedCatalog(prisma, items);
  return { catalog: new PrismaCatalogStore(prisma), close: () => prisma.$disconnect() };
}
