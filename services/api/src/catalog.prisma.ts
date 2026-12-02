// Prisma(PostgreSQL) 카탈로그 저장소 + 시드 (M3-1). db.ts·seed.ts 가 DATABASE_URL 이 있을 때만 불러온다.
//
// - catalog_items.data(JSONB)에 MarketFurnitureItem 을 통째로 넣고, 돌려줄 때도 data 를 그대로 쓴다.
//   category·width·depth·height·price·status 컬럼은 data 에서 뽑은 필터용 값, sort_order 는 fixture 순서.
// - 규칙은 MemoryCatalogStore 와 같다 (catalog.ts): 목록은 available 만 + 조건(이하), 단건은 status 무관.
import type { Prisma, PrismaClient } from "@prisma/client";
import type { CatalogQuery, CatalogStore } from "./catalog.js";
import type { MarketFurnitureItem } from "./types.js";

const asItem = (data: Prisma.JsonValue) => data as unknown as MarketFurnitureItem;
const ORDER: Prisma.CatalogItemOrderByWithRelationInput[] = [{ sortOrder: "asc" }, { itemId: "asc" }];

export class PrismaCatalogStore implements CatalogStore {
  constructor(private readonly prisma: PrismaClient) {}

  async list(q: CatalogQuery = {}) {
    const rows = await this.prisma.catalogItem.findMany({
      where: {
        status: "available",
        ...(q.category !== undefined ? { category: q.category } : {}),
        ...(q.maxWidth !== undefined ? { width: { lte: q.maxWidth } } : {}),
        ...(q.maxDepth !== undefined ? { depth: { lte: q.maxDepth } } : {}),
        ...(q.maxPrice !== undefined ? { price: { lte: q.maxPrice } } : {}),
      },
      orderBy: ORDER,
      select: { data: true },
    });
    return rows.map((r) => asItem(r.data));
  }

  async get(itemId: string) {
    const row = await this.prisma.catalogItem.findUnique({ where: { itemId }, select: { data: true } });
    return row ? asItem(row.data) : undefined;
  }

  async getMany(itemIds: string[]) {
    if (itemIds.length === 0) return [];
    const rows = await this.prisma.catalogItem.findMany({ where: { itemId: { in: itemIds } }, orderBy: ORDER, select: { data: true } });
    return rows.map((r) => asItem(r.data));
  }

  async count() {
    return this.prisma.catalogItem.count();
  }
}

/** MarketFurnitureItem → catalog_items 한 행 */
export function catalogRow(item: MarketFurnitureItem, sortOrder: number) {
  return {
    itemId: item.itemId,
    category: item.category,
    width: item.dimensions.width,
    depth: item.dimensions.depth,
    height: item.dimensions.height,
    price: item.price.amount,
    status: item.status,
    sortOrder,
    data: item as unknown as Prisma.InputJsonValue,
  };
}

export interface SeedResult {
  /** upsert 한 항목 수 (= 파일의 항목 수) */
  upserted: number;
  /** 파일에 없어서 지운 항목 수 */
  deleted: number;
  /** 시드 후 catalog_items 행 수 */
  total: number;
}

/**
 * catalog_items 를 items 와 똑같이 맞춘다 (트랜잭션 하나). 몇 번을 돌려도 결과가 같다.
 * - items 의 항목은 itemId 로 upsert (모든 컬럼·data 를 덮어쓴다), sort_order = 배열 순서.
 * - items 에 없는 itemId 는 지운다 — fixture 모드에서 파일에서 뺀 상품이 404 가 되는 것과 맞춘다.
 *   (품절은 지우지 말고 fixture 에서 status: "unavailable" 로 바꾼다 — 단건 조회는 계속 200)
 * items 는 loadCatalog() 로 이미 검증된 것이어야 한다.
 */
export async function seedCatalog(prisma: PrismaClient, items: MarketFurnitureItem[]): Promise<SeedResult> {
  if (items.length === 0) throw new Error("시드할 카탈로그 항목이 없습니다 — 빈 목록으로 catalog_items 를 비우지 않습니다");
  const ids = items.map((i) => i.itemId);
  const [removed] = await prisma.$transaction([
    prisma.catalogItem.deleteMany({ where: { itemId: { notIn: ids } } }),
    ...items.map((item, i) => {
      const row = catalogRow(item, i);
      return prisma.catalogItem.upsert({ where: { itemId: item.itemId }, create: row, update: row });
    }),
  ]);
  return { upserted: items.length, deleted: (removed as { count: number }).count, total: await prisma.catalogItem.count() };
}
