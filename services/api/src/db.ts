// 저장소 고르기 — 이 파일 한 군데에서만 한다.
// DATABASE_URL 이 있으면 Prisma(PostgreSQL): 사용자(users) + 방·배치안·초대(Store). 없으면 둘 다 메모리 (서버를 다시 켜면 비워진다).
// 테스트는 createApp 에 저장소를 직접 넘긴다 (Prisma 쪽은 TEST_DATABASE_URL 이 있을 때만 — test/stores.ts).
import type { Config } from "./config.js";
import { describeDatabase, withTimeouts } from "./dbUrl.js";
import { MemoryStore, type Store } from "./store.js";
import { MemoryUserStore, type UserStore } from "./users.js";

export interface Stores {
  kind: "postgres" | "memory";
  store: Store;
  users: UserStore;
  close(): Promise<void>;
}

export async function createStores(config: Pick<Config, "databaseUrl">): Promise<Stores> {
  if (!config.databaseUrl) {
    return { kind: "memory", store: new MemoryStore(), users: new MemoryUserStore(), close: async () => {} };
  }
  // DB 없이도 테스트·빌드가 돌게, Prisma 는 DATABASE_URL 이 있을 때만 불러온다
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaUserStore } = await import("./users.prisma.js");
  const { PrismaStore } = await import("./store.prisma.js");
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
    close: () => prisma.$disconnect(),
  };
}
