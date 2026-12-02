// 같은 테스트를 MemoryStore·PrismaStore 둘 다에서 돌린다 (M0-2).
// PrismaStore 는 TEST_DATABASE_URL 이 있을 때만 — 없으면 skip (CI). 테스트 DB 준비(migrate deploy)는 globalSetup.ts.
import { describe } from "vitest";
import { assertSafeTestDatabase, withTimeouts } from "../src/dbUrl.js";
import { MemoryEventStore, type EventStore } from "../src/events.js";
import { MemoryStore, type Store } from "../src/store.js";
import { MemoryUserStore, type UserStore } from "../src/users.js";
import { readDbEnv } from "./env.js";

export type StoreKind = "memory" | "postgres";
export const STORE_KINDS: StoreKind[] = ["memory", "postgres"];

const dbEnv = readDbEnv();
export const hasTestDatabase = Boolean(dbEnv.TEST_DATABASE_URL);

export interface OpenedStore {
  store: Store;
  /** 같은 DB 의 이벤트 저장소 (M0-3) */
  events: EventStore;
  /** 같은 DB 의 사용자 저장소 */
  users: UserStore;
  close(): Promise<void>;
}

/** title [memory] / title [postgres] 두 묶음을 만든다. postgres 쪽은 TEST_DATABASE_URL 이 없으면 skip */
export function describeStores(title: string, body: (kind: StoreKind) => void): void {
  for (const kind of STORE_KINDS) {
    describe.skipIf(kind === "postgres" && !hasTestDatabase)(`${title} [${kind}]`, () => body(kind));
  }
}

/** 빈 저장소를 연다. postgres 면 테스트 DB 의 테이블을 비운다 (개발 DB 와 같으면 비우기 전에 던진다) */
export async function openStore(kind: StoreKind): Promise<OpenedStore> {
  if (kind === "memory") return { store: new MemoryStore(), events: new MemoryEventStore(), users: new MemoryUserStore(), close: async () => {} };

  const url = dbEnv.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL 이 없습니다");
  assertSafeTestDatabase(url, { DATABASE_URL: dbEnv.DATABASE_URL, DIRECT_URL: dbEnv.DIRECT_URL });

  const { PrismaClient } = await import("@prisma/client");
  const { PrismaStore } = await import("../src/store.prisma.js");
  const { PrismaEventStore } = await import("../src/events.prisma.js");
  const { PrismaUserStore } = await import("../src/users.prisma.js");
  const prisma = new PrismaClient({ datasourceUrl: withTimeouts(url) });
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "invites", "layouts", "rooms", "users", "events" CASCADE');
  return {
    store: new PrismaStore(prisma),
    events: new PrismaEventStore(prisma),
    users: new PrismaUserStore(prisma),
    close: () => prisma.$disconnect(),
  };
}
