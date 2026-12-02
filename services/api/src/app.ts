// 집착 REST API 앱 (담당 E). listen 은 index.ts 가 한다 — 테스트는 createApp() 을 바로 쓴다.
// 계약: docs/openapi.yaml (요약 docs/api.md). 모든 본문은 packages/schema 로 검증한다.
import cors from "cors";
import express, { type Express } from "express";
import { loadConfig, type Config } from "./config.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { createEngineClient, type EngineClient } from "./engine.js";
import { authRouter } from "./routes/auth.js";
import { catalogRouter } from "./routes/catalog.js";
import { eventsRouter } from "./routes/events.js";
import { invitesRouter } from "./routes/invites.js";
import { internalRouter, postitsRouter } from "./routes/postits.js";
import { recommendRouter, savedOrTemplateLookup } from "./routes/recommend.js";
import { roomsRouter } from "./routes/rooms.js";
import { templatesRouter } from "./routes/templates.js";
import { validateRouter } from "./routes/validate.js";
import { MemoryStore, type Store } from "./store.js";
import { MemoryCatalogStore, loadCatalog, type CatalogStore } from "./catalog.js";
import { MemoryEventStore, type EventStore } from "./events.js";
import type { MarketFurnitureItem } from "./types.js";
import { MemoryUserStore, type UserStore } from "./users.js";
import type { AuthSettings } from "./auth.js";

export interface AppOptions {
  config?: Config;
  /**
   * 카탈로그 저장소 (M3-1). 실제 서버는 db.ts createStores() 가 고른 것(DATABASE_URL 이 있으면 catalog_items)을 넘긴다.
   * 배열이면 그 항목으로 메모리 저장소를 만든다 (테스트용). 없으면 fixtures/catalog*.json 을 읽어 검증한다.
   */
  catalog?: CatalogStore | MarketFurnitureItem[];
  /** 404 처리 앞에 라우트를 더 붙인다 (테스트용 임시 라우트) */
  extraRoutes?: (app: Express) => void;
  /** 엔진 클라이언트를 바꿔 끼운다 (테스트용). 없으면 config.engineUrl 로 만든다. */
  engine?: EngineClient;
  /** 방·배치안 저장소. 없으면 메모리 저장소 (서버를 다시 켜면 비워진다) */
  store?: Store;
  /** 로그인 사용자 저장소 (M0-1). 없으면 메모리. 실제 서버는 db.ts createStores() 가 고른 것을 넘긴다 */
  users?: UserStore;
  /** 퍼널 이벤트 저장소 (M0-3). 없으면 메모리. 실제 서버는 db.ts createStores() 가 고른 것(DATABASE_URL 이 있으면 events 테이블) */
  events?: EventStore;
}

export function createApp({ config = loadConfig(), catalog, extraRoutes, engine, store = new MemoryStore(), users = new MemoryUserStore(), events = new MemoryEventStore() }: AppOptions = {}): Express {
  const app = express();
  const catalogStore: CatalogStore = Array.isArray(catalog) ? new MemoryCatalogStore(catalog) : (catalog ?? new MemoryCatalogStore(loadCatalog()));
  app.disable("x-powered-by");
  // requireUser 가 읽는 인증 설정 (M0-1)
  const auth: AuthSettings = { jwtSecret: config.jwtSecret, allowDemoAuth: config.allowDemoAuth };
  app.locals.auth = auth;
  app.use(cors({ origin: config.corsOrigins }));
  app.use(express.json({ limit: "5mb" }));

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use(authRouter(users, config)); // M0-1 이메일 로그인 → JWT

  // fixture 는 createApp() 할 때 읽고 검증한다 — 틀리면 서버가 뜨지 않는다. (카탈로그는 DB 모드면 catalog_items)
  app.use(templatesRouter()); // M1-3
  app.use(catalogRouter(catalogStore)); // M3-1 (DATABASE_URL 이 있으면 catalog_items, 없으면 fixture)
  const engineClient = engine ?? createEngineClient(config.engineUrl);
  const findRoom = savedOrTemplateLookup(store);
  app.use(recommendRouter({ engine: engineClient, catalog: catalogStore, findRoom, events })); // M2-1 엔진 프록시 (템플릿 + 내 저장된 방)
  app.use(validateRouter({ engine: engineClient, catalog: catalogStore, findRoom })); // M4-2 배치 검사 (엔진 validate 프록시, 저장 안 함)
  app.use(roomsRouter(store, events)); // M0-2 방·배치안 저장 (DATABASE_URL 이 있으면 Postgres, 없으면 메모리) + M5-1 게스트 읽기
  app.use(invitesRouter(store, config, events)); // M5-1 초대 링크·QR
  app.use(postitsRouter({ store, engine: engineClient, catalog: catalogStore, events })); // M5-2 포스트잇 + 제안 미리보기
  app.use(internalRouter({ store, internalToken: config.realtimeInternalToken, events })); // M5-2 실시간 서버 전용

  app.use(eventsRouter({ events, store, users, adminEmails: config.adminEmails })); // M0-3 POST /events + GET /admin/funnel

  extraRoutes?.(app);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
