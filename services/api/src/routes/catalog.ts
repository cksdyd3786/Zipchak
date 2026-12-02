// M3-1 GET /catalog, GET /catalog/:itemId — 큐레이션 카탈로그.
// 저장소(CatalogStore)는 db.ts 가 고른다: DATABASE_URL 이 있으면 catalog_items 테이블(npm run db:seed 로 채움), 없으면 fixture (src/catalog.ts).
import { Router, type Request } from "express";
import { MemoryCatalogStore, loadCatalog, type CatalogQuery, type CatalogStore } from "../catalog.js";
import { AppError } from "../errors.js";
import { CATEGORIES } from "../schema.js";

// 예전 경로에서 불러오던 것들 (테스트·다른 라우트)
export { CATALOG_PATH, filterCatalog, loadCatalog, type CatalogQuery } from "../catalog.js";

/** docs/openapi.yaml /catalog parameters. 틀린 값은 모아서 400 VALIDATION_FAILED. 모르는 파라미터는 무시한다. */
export function parseCatalogQuery(query: Request["query"]): CatalogQuery {
  const errors: { path: string; message: string }[] = [];
  const parsed: CatalogQuery = {};

  const single = (name: string): string | undefined => {
    const v = query[name];
    if (v === undefined) return undefined;
    if (typeof v !== "string") {
      errors.push({ path: name, message: "한 번만, 문자열로 보내야 합니다" });
      return undefined;
    }
    return v;
  };

  const category = single("category");
  if (category !== undefined) {
    if (CATEGORIES.includes(category)) parsed.category = category;
    else errors.push({ path: "category", message: `다음 중 하나여야 합니다: ${CATEGORIES.join(", ")}` });
  }

  const integer = (name: "maxWidth" | "maxDepth" | "maxPrice", minimum: number) => {
    const raw = single(name);
    if (raw === undefined) return;
    const n = Number(raw);
    if (/^\d+$/.test(raw) && Number.isSafeInteger(n) && n >= minimum) parsed[name] = n;
    else errors.push({ path: name, message: `${minimum} 이상의 정수여야 합니다` });
  };
  integer("maxWidth", 1);
  integer("maxDepth", 1);
  integer("maxPrice", 0);

  if (errors.length) {
    throw new AppError("VALIDATION_FAILED", 400, "카탈로그 조회 파라미터가 잘못되었습니다", { in: "query", errors });
  }
  return parsed;
}

export function catalogRouter(catalog: CatalogStore = new MemoryCatalogStore(loadCatalog())): Router {
  const router = Router();

  router.get("/catalog", (req, res, next) => {
    let q: CatalogQuery;
    try {
      q = parseCatalogQuery(req.query);
    } catch (err) {
      return next(err);
    }
    catalog.list(q).then((items) => res.json(items), next);
  });

  // GET /catalog/:itemId — 목록과 달리 status = unavailable 도 돌려준다.
  // 이미 저장된 배치안의 가구를 3D·구매 패널(M3-5)에 계속 보여 주고, 품절 표시는 웹이 status 로 한다.
  router.get("/catalog/:itemId", (req, res, next) => {
    catalog.get(req.params.itemId).then((item) => {
      if (!item) return next(new AppError("NOT_FOUND", 404, "상품을 찾을 수 없습니다", { itemId: req.params.itemId }));
      res.json(item);
    }, next);
  });
  return router;
}
