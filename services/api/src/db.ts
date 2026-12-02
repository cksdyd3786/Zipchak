// 저장소 고르기 — 이 파일 한 군데에서만 한다.
// DATABASE_URL 이 있으면 Prisma(PostgreSQL), 없으면 메모리 (서버를 다시 켜면 비워진다. 테스트·CI 는 항상 메모리).
// #13 에서 rooms·layouts·invites(Store)도 여기서 Prisma 구현으로 바꿔 끼운다.
import type { Config } from "./config.js";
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
  const prisma = new PrismaClient({ datasourceUrl: config.databaseUrl });
  await prisma.$connect();
  return {
    kind: "postgres",
    store: new MemoryStore(), // TODO(#13) rooms·layouts·invites Prisma 구현
    users: new PrismaUserStore(prisma),
    close: () => prisma.$disconnect(),
  };
}
