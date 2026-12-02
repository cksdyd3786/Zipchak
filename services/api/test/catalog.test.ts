// M3-1 카탈로그. 같은 API 테스트를 [fixture](메모리) · [postgres](catalog_items, TEST_DATABASE_URL 있을 때만) 두 번 돈다.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { MemoryCatalogStore, catalogFiles } from "../src/catalog.js";
import { loadConfig } from "../src/config.js";
import { EMPTY_CATALOG_WARNING, warnIfCatalogEmpty } from "../src/db.js";
import type { EngineClient } from "../src/engine.js";
import { CATALOG_PATH, filterCatalog, loadCatalog } from "../src/routes/catalog.js";
import { loadTemplates } from "../src/routes/templates.js";
import { readJsonFile } from "../src/paths.js";
import { validate } from "../src/schema.js";
import type { MarketFurnitureItem } from "../src/types.js";
import { describeCatalogs, hasTestDatabase, openCatalog, openTestPrisma, testDatabaseUrl, type OpenedCatalog } from "./catalogStores.js";
import { startServer, type TestServer } from "./helpers.js";

const fixture = readJsonFile(CATALOG_PATH) as MarketFurnitureItem[];
const ids = (items: MarketFurnitureItem[]) => items.map((i) => i.itemId);
const byId = (id: string) => {
  const item = fixture.find((i) => i.itemId === id);
  if (!item) throw new Error(`fixture 에 ${id} 가 없습니다`);
  return item;
};

/** 추천 프록시가 엔진에 넘긴 본문을 잡아 두는 가짜 엔진 */
function captureEngine() {
  const sent: Record<string, unknown>[] = [];
  const engine: EngineClient = {
    get: async () => ({}),
    post: async (_path, body) => {
      sent.push(body as Record<string, unknown>);
      return { layouts: [], partial: false };
    },
  };
  return { engine, sent };
}

describeCatalogs("GET /catalog (M3-1)", (kind) => {
  let server: TestServer;
  let db: OpenedCatalog;
  beforeAll(async () => {
    db = await openCatalog(kind, loadCatalog());
    server = await startServer(createApp({ config: loadConfig({}), catalog: db.catalog }));
  });
  afterAll(async () => {
    await server?.close();
    await db?.close();
  });

  const get = async (qs = "") => {
    const res = await fetch(`${server.url}/catalog${qs}`);
    return { status: res.status, body: await res.json() };
  };

  it("파라미터 없이 → 전체 25개, 모두 스키마 통과, fixture 순서", async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body).toHaveLength(25);
    for (const item of body) expect(validate("market-furniture-item", item)).toEqual({ valid: true });
    expect(body).toEqual(fixture);
  });

  it("category 필터", async () => {
    const { status, body } = await get("?category=desk");
    expect(status).toBe(200);
    expect(body.length).toBeGreaterThan(0);
    expect(body.every((i: MarketFurnitureItem) => i.category === "desk")).toBe(true);
    expect(ids(body)).toEqual(ids(fixture.filter((i) => i.category === "desk")));
  });

  it("maxWidth 필터 (이하)", async () => {
    const { body } = await get("?maxWidth=1000");
    const expected = fixture.filter((i) => i.dimensions.width <= 1000);
    expect(expected.length).toBeGreaterThan(0);
    expect(expected.length).toBeLessThan(25);
    expect(ids(body)).toEqual(ids(expected));
  });

  it("maxDepth 필터 (이하)", async () => {
    const { body } = await get("?maxDepth=400");
    const expected = fixture.filter((i) => i.dimensions.depth <= 400);
    expect(expected.length).toBeGreaterThan(0);
    expect(expected.length).toBeLessThan(25);
    expect(ids(body)).toEqual(ids(expected));
  });

  it("category + maxWidth + maxDepth 조합", async () => {
    const { body } = await get("?category=desk&maxWidth=1200&maxDepth=600");
    const expected = fixture.filter((i) => i.category === "desk" && i.dimensions.width <= 1200 && i.dimensions.depth <= 600);
    expect(expected.length).toBeGreaterThan(0);
    expect(ids(body)).toEqual(ids(expected));
  });

  it("필터 4개 조합 — 조건마다 빠지는 상품이 있다", async () => {
    const { status, body } = await get("?category=desk&maxWidth=1200&maxDepth=600&maxPrice=100000");
    expect(status).toBe(200);
    // micke_1050 은 가격, trotten_1200 은 깊이, lagkapten_alex_1400 은 폭, 다른 카테고리는 category 로 빠진다
    expect(ids(body)).toEqual(["cat_desk_micke_730", "cat_desk_lagkapten_1200"]);
    const expected = fixture.filter(
      (i) => i.category === "desk" && i.dimensions.width <= 1200 && i.dimensions.depth <= 600 && i.price.amount <= 100000,
    );
    expect(ids(body)).toEqual(ids(expected));
    // 경계값: 정확히 같은 값은 포함 (이하)
    expect(ids((await get("?category=desk&maxWidth=730&maxDepth=500&maxPrice=69900")).body)).toEqual(["cat_desk_micke_730"]);
    expect(ids((await get("?category=desk&maxWidth=730&maxDepth=500&maxPrice=69899")).body)).toEqual([]);
  });

  it("maxPrice 필터 (이하, 0 허용)", async () => {
    const { body } = await get("?maxPrice=50000");
    expect(ids(body)).toEqual(ids(fixture.filter((i) => i.price.amount <= 50000)));
    expect((await get("?maxPrice=0")).status).toBe(200);
  });

  it("잘못된 category → 400 VALIDATION_FAILED", async () => {
    const { status, body } = await get("?category=spaceship");
    expect(status).toBe(400);
    expect(body.error.code).toBe("VALIDATION_FAILED");
    expect(body.error.details.errors[0].path).toBe("category");
  });

  it.each(["maxWidth=abc", "maxWidth=0", "maxWidth=12.5", "maxDepth=-1", "maxPrice=", "category=bed&category=desk"])(
    "잘못된 파라미터 %s → 400",
    async (qs) => {
      const { status, body } = await get(`?${qs}`);
      expect(status).toBe(400);
      expect(body.error.code).toBe("VALIDATION_FAILED");
    },
  );

  describe("GET /catalog/:itemId (M3-1·M3-5)", () => {
    it("있는 itemId → 200, fixture 와 같은 상품 (스키마 통과)", async () => {
      const target = fixture[3];
      const { status, body } = await get(`/${target.itemId}`);
      expect(status).toBe(200);
      expect(body).toEqual(target);
      expect(validate("market-furniture-item", body)).toEqual({ valid: true });
    });

    it.each(["cat_does_not_exist", "room_01HX0000000000000000000000", "%20"])("없는 itemId %s → 404 NOT_FOUND", async (id) => {
      const { status, body } = await get(`/${id}`);
      expect(status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
      expect(body.error.details.itemId).toBe(decodeURIComponent(id));
    });
  });
});

describeCatalogs("status = unavailable (M3-1)", (kind) => {
  // 책상 두 개를 품절로 바꾼 카탈로그
  const soldOutIds = ["cat_desk_lagkapten_1200", "cat_desk_micke_1050"];
  const items = fixture.map((i) => (soldOutIds.includes(i.itemId) ? { ...i, status: "unavailable" as const } : i));
  const { engine, sent } = captureEngine();

  let server: TestServer;
  let db: OpenedCatalog;
  beforeAll(async () => {
    db = await openCatalog(kind, items);
    server = await startServer(createApp({ config: loadConfig({}), catalog: db.catalog, engine }));
  });
  afterAll(async () => {
    await server?.close();
    await db?.close();
  });

  const get = async (path: string) => {
    const res = await fetch(server.url + path);
    return { status: res.status, body: await res.json() };
  };

  it("목록에서 빠진다 (파라미터 없이 · 필터 조합 모두)", async () => {
    const all = await get("/catalog");
    expect(all.body).toHaveLength(23);
    expect(ids(all.body)).toEqual(ids(fixture.filter((i) => !soldOutIds.includes(i.itemId))));
    const combo = await get("/catalog?category=desk&maxWidth=1200&maxDepth=600&maxPrice=100000");
    expect(ids(combo.body)).toEqual(["cat_desk_micke_730"]);
  });

  it("단건은 200 으로 돌려준다 (저장된 배치안이 계속 보이도록)", async () => {
    const { status, body } = await get("/catalog/cat_desk_lagkapten_1200");
    expect(status).toBe(200);
    expect(body).toEqual({ ...byId("cat_desk_lagkapten_1200"), status: "unavailable" });
  });

  it("추천 프록시는 저장소의 available 상품만 엔진에 넘긴다", async () => {
    const res = await fetch(`${server.url}/rooms/${loadTemplates()[0].roomId}/recommend`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answers: {} }),
    });
    expect(res.status).toBe(200);
    const catalog = sent.at(-1)?.catalog as MarketFurnitureItem[];
    expect(ids(catalog)).toEqual(ids(items.filter((i) => i.status === "available")));
    expect(catalog).toHaveLength(23);
  });

  it("getMany 는 status 와 상관없이, 없는 itemId 는 빼고 돌려준다 (포스트잇 미리보기)", async () => {
    const got = await db.catalog.getMany(["cat_desk_lagkapten_1200", "cat_does_not_exist", "cat_desk_micke_730"]);
    expect(ids(got).sort()).toEqual(["cat_desk_lagkapten_1200", "cat_desk_micke_730"]);
    expect(await db.catalog.getMany([])).toEqual([]);
    expect(await db.catalog.count()).toBe(25);
  });
});

describe("기본 createApp() (fixture 모드) — 예전 동작 그대로", () => {
  it("catalog 를 안 넘기면 fixtures/catalog*.json(*.sample.json 제외) 25개", async () => {
    const s = await startServer(createApp({ config: loadConfig({}) }));
    try {
      const list = await (await fetch(`${s.url}/catalog`)).json();
      expect(list).toEqual(fixture);
    } finally {
      await s.close();
    }
  });

  it("배열을 넘기면 그 항목만 (테스트용)", async () => {
    const soldOut = { ...fixture[0], status: "unavailable" as const };
    const s = await startServer(createApp({ config: loadConfig({}), catalog: [soldOut, fixture[1]] }));
    try {
      expect((await fetch(`${s.url}/catalog/${soldOut.itemId}`)).status).toBe(200);
      expect(ids(await (await fetch(`${s.url}/catalog`)).json())).toEqual([fixture[1].itemId]);
    } finally {
      await s.close();
    }
  });
});

describe("filterCatalog", () => {
  it("status = unavailable 은 빼고 돌려준다", () => {
    const items = [fixture[0], { ...fixture[1], status: "unavailable" as const }];
    expect(ids(filterCatalog(items, {}))).toEqual([fixture[0].itemId]);
  });
});

describe("catalogFiles · loadCatalog — 검증", () => {
  const dir = mkdtempSync(join(tmpdir(), "zipchak-cat-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("fixture 25개를 읽는다 (catalog.sample.json 은 빼고)", () => {
    expect(catalogFiles().map((f) => basename(f))).toEqual(["catalog.json"]);
    expect(loadCatalog()).toHaveLength(25);
  });

  it("catalog*.json 만, *.sample.json 빼고, 파일 이름순", () => {
    const d = mkdtempSync(join(dir, "files-"));
    for (const name of ["catalog.json", "catalog-b.json", "catalog.sample.json", "room.sample.json", "my-catalog.json"]) {
      writeFileSync(join(d, name), "[]");
    }
    expect(catalogFiles(d).map((f) => basename(f))).toEqual(["catalog-b.json", "catalog.json"]);
  });

  it("틀린 항목이 하나라도 있으면 파일·몇 번째·itemId·경로를 담아 던진다", () => {
    const path = join(dir, "catalog.json");
    writeFileSync(path, JSON.stringify([fixture[0], { ...fixture[1], dimensions: { width: 0, depth: 1, height: 1 } }]));
    expect(() => loadCatalog(path)).toThrow(new RegExp(`catalog\\.json 2번째 항목 \\[1\\] ${fixture[1].itemId}[\\s\\S]*/dimensions/width`));
  });

  it("여러 파일 사이에 itemId 가 겹치면 던진다", () => {
    const a = join(dir, "catalog-a.json");
    const b = join(dir, "catalog-z.json");
    writeFileSync(a, JSON.stringify([fixture[0]]));
    writeFileSync(b, JSON.stringify([fixture[1], fixture[0]]));
    expect(() => loadCatalog([a, b])).toThrow(/catalog-z\.json 2번째 항목[\s\S]*catalog-a\.json 1번째 항목과 겹칩니다/);
  });

  it("배열이 아니면 던진다", () => {
    const path = join(dir, "obj.json");
    writeFileSync(path, "{}");
    expect(() => loadCatalog(path)).toThrow(/배열/);
  });
});

describe("시작 경고 — DB 카탈로그가 비었을 때", () => {
  it("postgres 인데 0개면 db:seed 안내를 한 번 찍는다", async () => {
    const logs: string[] = [];
    expect(await warnIfCatalogEmpty({ kind: "postgres", catalog: new MemoryCatalogStore([]) }, (m) => logs.push(m))).toBe(true);
    expect(logs).toEqual([EMPTY_CATALOG_WARNING]);
    expect(EMPTY_CATALOG_WARNING).toContain("npm run db:seed 를 먼저 실행하세요");
  });

  it("항목이 있거나 메모리 모드면 조용하다", async () => {
    const logs: string[] = [];
    expect(await warnIfCatalogEmpty({ kind: "postgres", catalog: new MemoryCatalogStore(fixture) }, (m) => logs.push(m))).toBe(false);
    expect(await warnIfCatalogEmpty({ kind: "memory", catalog: new MemoryCatalogStore([]) }, (m) => logs.push(m))).toBe(false);
    expect(logs).toEqual([]);
  });
});

// npm run db:seed 를 실제로 띄운다 (tsx src/seed.ts). cwd 를 임시 폴더로 둬서 services/api/.env 를 읽지 않게 한다.
const API_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const TSX_CLI = join(dirname(createRequire(join(API_DIR, "package.json")).resolve("tsx/package.json")), "dist", "cli.mjs");
function runSeed(dir: string, databaseUrl: string) {
  const r = spawnSync(process.execPath, [TSX_CLI, join(API_DIR, "src", "seed.ts"), "--dir", dir], {
    cwd: dir,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: "utf8",
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe("npm run db:seed — 검증 실패", () => {
  const dir = mkdtempSync(join(tmpdir(), "zipchak-seed-bad-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("틀린 항목이 있으면 파일·몇 번째를 찍고 exit 1, DB 에는 붙지 않는다", () => {
    writeFileSync(join(dir, "catalog.json"), JSON.stringify(fixture.slice(0, 2)));
    writeFileSync(join(dir, "catalog-extra.json"), JSON.stringify([fixture[2], { ...fixture[3], price: { amount: -1, currency: "KRW" } }]));
    // 붙으려 하면 바로 실패할 주소 — 검증에서 멈춰야 한다
    const { status, out } = runSeed(dir, "postgresql://nobody:secretpw@127.0.0.1:1/none");
    expect(status).toBe(1);
    expect(out).toMatch(new RegExp(`catalog-extra\\.json 2번째 항목 \\[1\\] ${fixture[3].itemId}[\\s\\S]*/price/amount`));
    expect(out).toContain("DB 는 건드리지 않았습니다");
    expect(out).not.toContain("secretpw"); // 주소(비밀번호)를 찍지 않는다
  }, 60_000);
});

describe.skipIf(!hasTestDatabase)("npm run db:seed [postgres]", () => {
  const dir = mkdtempSync(join(tmpdir(), "zipchak-seed-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const readRows = async () => {
    const prisma = await openTestPrisma();
    try {
      return await prisma.catalogItem.findMany({ orderBy: { itemId: "asc" } });
    } finally {
      await prisma.$disconnect();
    }
  };

  it("두 번 돌려도 개수·내용이 같다 (fixture 와 같은 25개)", async () => {
    writeFileSync(join(dir, "catalog.json"), JSON.stringify(fixture));
    writeFileSync(join(dir, "catalog.sample.json"), JSON.stringify([{ nope: true }])); // 예시 파일은 읽지도 않는다

    const prisma = await openTestPrisma();
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "catalog_items"');
    await prisma.$disconnect();

    const first = runSeed(dir, testDatabaseUrl());
    expect(first.status, first.out).toBe(0);
    expect(first.out).toContain("upsert 25개, 삭제 0개 → 현재 25개");
    const rowsAfterFirst = await readRows();

    const second = runSeed(dir, testDatabaseUrl());
    expect(second.status, second.out).toBe(0);
    expect(second.out).toContain("upsert 25개, 삭제 0개 → 현재 25개");
    const rowsAfterSecond = await readRows();

    expect(rowsAfterSecond).toHaveLength(25);
    expect(rowsAfterSecond).toEqual(rowsAfterFirst);
    expect(rowsAfterSecond.map((r) => r.data)).toEqual([...fixture].sort((a, b) => a.itemId.localeCompare(b.itemId)));
    // 컬럼은 data 에서 뽑은 값
    const micke = rowsAfterSecond.find((r) => r.itemId === "cat_desk_micke_730");
    expect(micke).toMatchObject({ category: "desk", width: 730, depth: 500, height: 750, price: 69900, status: "available", sortOrder: 0 });
    // 주소의 비밀번호는 찍지 않는다
    const password = decodeURIComponent(new URL(testDatabaseUrl()).password);
    if (password) expect(first.out + second.out).not.toContain(password);
  }, 120_000);

  it("파일에서 바뀐 값은 덮어쓰고, 빠진 항목은 지운다 — 다시 돌리면 원래대로", async () => {
    const changed = fixture.slice(1).map((i) => (i.itemId === "cat_desk_micke_1050" ? { ...i, status: "unavailable" as const } : i));
    writeFileSync(join(dir, "catalog.json"), JSON.stringify(changed));
    const r = runSeed(dir, testDatabaseUrl());
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain("upsert 24개, 삭제 1개 → 현재 24개");
    const rows = await readRows();
    expect(rows.find((x) => x.itemId === fixture[0].itemId)).toBeUndefined();
    expect(rows.find((x) => x.itemId === "cat_desk_micke_1050")).toMatchObject({ status: "unavailable", sortOrder: 0 });

    writeFileSync(join(dir, "catalog.json"), JSON.stringify(fixture));
    expect(runSeed(dir, testDatabaseUrl()).status).toBe(0);
    expect(await readRows()).toHaveLength(25);
  }, 120_000);

  it("DB 가 비면 시작 경고가 나온다", async () => {
    const prisma = await openTestPrisma();
    const { PrismaCatalogStore } = await import("../src/catalog.prisma.js");
    try {
      await prisma.$executeRawUnsafe('TRUNCATE TABLE "catalog_items"');
      const logs: string[] = [];
      expect(await warnIfCatalogEmpty({ kind: "postgres", catalog: new PrismaCatalogStore(prisma) }, (m) => logs.push(m))).toBe(true);
      expect(logs).toEqual([EMPTY_CATALOG_WARNING]);
    } finally {
      await prisma.$disconnect();
    }
  });
});
