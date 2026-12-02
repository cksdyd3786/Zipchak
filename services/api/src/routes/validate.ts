// M4-2 배치 검사 — POST /layouts/:layoutId/validate (docs/openapi.yaml validateLayout, 엔진 POST /v1/layouts:validate 프록시)
//
// - 본문 FurnitureLayout 을 ajv 로 검증(400 VALIDATION_FAILED). 경로 layoutId ≠ 본문 layoutId 도 400.
// - 아무것도 저장하지 않는다 — 추천으로 받아 아직 저장 안 된 배치안도 검사할 수 있다. 저장된 배치안이 있어도 읽지 않는다.
// - 방은 본문 roomId 로, 추천(recommend.ts)과 같은 FindRoom 으로 찾는다: 템플릿은 인증 없이, 저장된 방은 Bearer 주인만, 그 밖은 404.
// - 엔진 호출·응답 검사는 포스트잇 제안 미리보기와 같은 validateWithEngine (layoutCheck.ts). 엔진 다운·응답 모양 다름 → 502.
import { Router, type RequestHandler } from "express";
import { authenticate } from "../auth.js";
import type { CatalogStore } from "../catalog.js";
import type { EngineClient } from "../engine.js";
import { AppError } from "../errors.js";
import { validateWithEngine } from "../layoutCheck.js";
import { validateBody } from "../schema.js";
import type { FurnitureLayout } from "../types.js";
import type { FindRoom } from "./recommend.js";

export interface ValidateRouterOptions {
  engine: EngineClient;
  findRoom: FindRoom;
  catalog: CatalogStore;
}

export function validateRouter({ engine, findRoom, catalog }: ValidateRouterOptions): Router {
  const router = Router();

  router.post(
    "/layouts/:layoutId/validate",
    validateBody("furniture-layout"),
    handle(async (req, res) => {
      const layout = req.body as FurnitureLayout;
      const { layoutId } = req.params;
      if (layout.layoutId !== layoutId) {
        throw new AppError("VALIDATION_FAILED", 400, "경로의 layoutId 와 본문의 layoutId 가 다릅니다", {
          errors: [{ path: "/layoutId", message: `경로 값(${layoutId})과 같아야 합니다` }],
        });
      }
      const room = await findRoom(layout.roomId, () => (req.get("authorization") ? authenticate(req) : undefined));
      if (!room) throw new AppError("NOT_FOUND", 404, "방을 찾을 수 없습니다", { roomId: layout.roomId });

      res.json(await validateWithEngine(engine, catalog, room, layout));
    }),
  );
  return router;
}

/** Express 4 는 async 핸들러의 reject 를 잡지 않는다 → next(err) 로 넘긴다. */
function handle(fn: (...args: Parameters<RequestHandler>) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}
