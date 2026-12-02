// 저장소 고르기 — 이 파일 한 군데에서만 한다.
// DATABASE_URL 이 있으면 Prisma(PostgreSQL): 사용자(users) + 방·배치안·초대(Store) + 카탈로그(catalog_items, M3-1) + 퍼널 이벤트(events, M0-3).
// 없으면 사용자·방·이벤트는 메모리(서버를 다시 켜면 비워진다), 카탈로그는 fixtures/catalog*.json.
// 테스트는 createApp 에 저장소를 직접 넘긴다 (Prisma 쪽은 TEST_DATABASE_URL 이 있을 때만 — test/stores.ts).
import { MemoryCatalogStore, loadCatalog, type CatalogStore } from "./catalog.js";
import type { Config } from "./config.js";
import { MemoryEventStore, type EventStore } from "./events.js";
import { describeDatabase, withTimeouts } from "./dbUrl.js";
import { MemoryStore, type Store } from "./store.js";
import { MemoryUserStore, type UserStore } from "./users.js";

export interface Stores {
  kind: "postgres" | "memory";
  store: Store;
  users: UserStore;
  catalog: CatalogStore;
  events: EventStore;
  close(): Promise<void>;
}

export async function createStores(config: Pick<Config, "databaseUrl">): Promise<Stores> {
  if (!config.databaseUrl) {
    return { kind: "memory", store: new MemoryStore(), users: new MemoryUserStore(), catalog: new MemoryCatalogStore(loadCatalog()), events: new MemoryEventStore(), close: async () => {} };
  }
  // DB 없이도 테스트·빌드가 돌게, Prisma 는 DATABASE_URL 이 있을 때만 불러온다
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaUserStore } = await import("./users.prisma.js");
  const { PrismaStore } = await import("./store.prisma.js");
  const { PrismaCatalogStore } = await import("./catalog.prisma.js");
  const { PrismaEventStore } = await import("./events.prisma.js");
  // Neon 은 쉬다가 첫 연결 때 깨어나느라 느릴 수 있다 → connect_timeout·pool_timeout 을 넉넉히 (dbUrl.ts)
  const prisma = new PrismaClient({ datasourceUrl: withTimeouts(config.databaseUrl) });
  try {
    await prisma.$connect();
  } catch (err) {
    await prisma.$disconnect().catch(() => {});
    throw new Error(`PostgreSQL(${describeDatabase(config.databaseUrl)})에 연결하지 못했습니다: ${(err as Error).message}`);
  }
  return {
    kind: "postgres",
    store: new PrismaStore(prisma),
    users: new PrismaUserStore(prisma),
    catalog: new PrismaCatalogStore(prisma),
    events: new PrismaEventStore(prisma),
    close: () => prisma.$disconnect(),
  };
}

export const EMPTY_CATALOG_WARNING = "[api] catalog_items 가 비어 있습니다 — GET /catalog 가 빈 목록을 돌려줍니다. npm run db:seed 를 먼저 실행하세요.";

/** DB 모드인데 카탈로그가 비어 있으면 경고 한 줄 (서버는 그대로 뜬다). 경고했으면 true */
export async function warnIfCatalogEmpty(stores: Pick<Stores, "kind" | "catalog">, warn: (msg: string) => void = console.warn): Promise<boolean> {
  if (stores.kind !== "postgres") return false;
  if ((await stores.catalog.count()) > 0) return false;
  warn(EMPTY_CATALOG_WARNING);
  return true;
}
