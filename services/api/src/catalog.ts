// M3-1 카탈로그 원본 읽기 + 저장소.
//
// - 원본 = packages/schema/fixtures/catalog*.json (*.sample.json 은 예시라 뺀다). 파일 이름순으로 읽고, 항목마다 MarketFurnitureItem 으로 검증한다.
// - 저장소(CatalogStore)는 두 가지. db.ts 가 고른다:
//     · MemoryCatalogStore — DATABASE_URL 이 없을 때. 시작할 때 fixture 를 읽는다 (틀리면 서버가 뜨지 않는다).
//     · PrismaCatalogStore (catalog.prisma.ts) — DATABASE_URL 이 있을 때. catalog_items 테이블. 채우는 건 npm run db:seed.
// - 두 저장소의 규칙은 같다: 목록은 status = available 만 + 조건(이하) 모두 만족, 순서는 fixture 순서. 단건은 status 와 상관없이.
import { readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { FIXTURES_DIR, readJsonFile } from "./paths.js";
import { formatIssues, validate } from "./schema.js";
import type { MarketFurnitureItem } from "./types.js";

/** 예전 단일 파일 경로 (테스트·다른 모듈이 fixture 를 직접 읽을 때 쓴다) */
export const CATALOG_PATH = join(FIXTURES_DIR, "catalog.json");

/** dir 안의 catalog*.json 중 *.sample.json 이 아닌 것, 파일 이름순 (전체 경로) */
export function catalogFiles(dir: string = FIXTURES_DIR): string[] {
  return readdirSync(dir)
    .filter((name) => /^catalog.*\.json$/i.test(name) && !/\.sample\.json$/i.test(name))
    .sort()
    .map((name) => join(dir, name));
}

/**
 * 카탈로그 파일들을 읽어 항목마다 MarketFurnitureItem 으로 검증한다. 순서 = 파일 순서 → 파일 안 순서.
 * 하나라도 틀리면(스키마·배열 아님·itemId 중복) 어느 파일의 몇 번째 항목인지 모두 모아 던진다.
 */
export function loadCatalog(paths: string | string[] = catalogFiles()): MarketFurnitureItem[] {
  const files = typeof paths === "string" ? [paths] : paths;
  if (files.length === 0) throw new Error(`카탈로그 파일이 없습니다 (${FIXTURES_DIR} 의 catalog*.json, *.sample.json 제외)`);

  const items: MarketFurnitureItem[] = [];
  const seen = new Map<string, string>();
  const problems: string[] = [];
  for (const file of files) {
    const data = readJsonFile(file);
    if (!Array.isArray(data)) {
      problems.push(`- ${file}: MarketFurnitureItem[] 배열이어야 합니다`);
      continue;
    }
    data.forEach((item, i) => {
      const id = (item as { itemId?: unknown })?.itemId;
      const where = `- ${file} ${i + 1}번째 항목 [${i}] ${typeof id === "string" ? id : "(itemId 없음)"}`;
      const result = validate("market-furniture-item", item);
      if (!result.valid) {
        problems.push(`${where}\n${formatIssues(result.errors)}`);
        return;
      }
      const at = `${basename(file)} ${i + 1}번째`;
      const first = seen.get(id as string);
      if (first) {
        problems.push(`${where}\n  itemId 가 ${first} 항목과 겹칩니다`);
        return;
      }
      seen.set(id as string, at);
      items.push(item as MarketFurnitureItem);
    });
  }
  if (problems.length) {
    throw new Error(`카탈로그에 MarketFurnitureItem 스키마를 통과하지 못한 항목이 있습니다:\n${problems.join("\n")}`);
  }
  return items;
}

/** GET /catalog 조건. 모두 "이하" */
export interface CatalogQuery {
  category?: string;
  maxWidth?: number;
  maxDepth?: number;
  maxPrice?: number;
}

/** status = available 만, 그리고 주어진 조건(이하)을 모두 만족하는 항목. 원래 순서를 지킨다. */
export function filterCatalog(items: MarketFurnitureItem[], q: CatalogQuery): MarketFurnitureItem[] {
  return items.filter(
    (item) =>
      item.status === "available" &&
      (q.category === undefined || item.category === q.category) &&
      (q.maxWidth === undefined || item.dimensions.width <= q.maxWidth) &&
      (q.maxDepth === undefined || item.dimensions.depth <= q.maxDepth) &&
      (q.maxPrice === undefined || item.price.amount <= q.maxPrice),
  );
}

export interface CatalogStore {
  /** status = available 이고 조건을 모두 만족하는 항목, fixture 순서 (GET /catalog, 추천 프록시) */
  list(q?: CatalogQuery): Promise<MarketFurnitureItem[]>;
  /** status 와 상관없이 하나. 없으면 undefined (GET /catalog/:itemId) */
  get(itemId: string): Promise<MarketFurnitureItem | undefined>;
  /** status 와 상관없이 itemIds 중 있는 것 (포스트잇 제안 미리보기) */
  getMany(itemIds: string[]): Promise<MarketFurnitureItem[]>;
  /** 전체 항목 수 (status 무관). 시작할 때 비었는지 본다 */
  count(): Promise<number>;
}

export class MemoryCatalogStore implements CatalogStore {
  private readonly byId: Map<string, MarketFurnitureItem>;

  constructor(private readonly items: MarketFurnitureItem[]) {
    this.byId = new Map(items.map((item) => [item.itemId, item]));
  }

  async list(q: CatalogQuery = {}) {
    return filterCatalog(this.items, q);
  }

  async get(itemId: string) {
    return this.byId.get(itemId);
  }

  async getMany(itemIds: string[]) {
    const wanted = new Set(itemIds);
    return this.items.filter((item) => wanted.has(item.itemId));
  }

  async count() {
    return this.items.length;
  }
}
