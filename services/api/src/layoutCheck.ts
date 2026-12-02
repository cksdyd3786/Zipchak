// 엔진 POST /v1/layouts:validate 호출 (docs/api.md 엔진 절). 저장하지 않는다.
// 쓰는 곳: POST /layouts/:layoutId/validate (M4-2), POST /layouts/:layoutId/postits/:postitId/preview (M5-2)
//
// - 엔진에는 { room, layout, catalog } 를 넘긴다. catalog 는 배치안이 쓰는 catalogItemId 의 상품만 (없으면 엔진이 카테고리 기본값을 쓴다).
// - 엔진 응답이 ValidateResult({ violations, analysis }) 모양이 아니면 502 ENGINE_UNAVAILABLE.
//   analysis 는 FurnitureLayout.analysis 스키마로, violations 는 analysis.violations 스키마로 검사한다.
import type { CatalogStore } from "./catalog.js";
import { unavailable, type EngineClient } from "./engine.js";
import { validate, validateLayoutPart } from "./schema.js";
import type { FurnitureLayout, RoomData } from "./types.js";

export const ENGINE_VALIDATE_PATH = "/v1/layouts:validate";

export interface ValidateResult {
  violations: unknown[];
  /** FurnitureLayout.analysis 스키마 (object | null) */
  analysis: unknown;
}

export async function validateWithEngine(
  engine: EngineClient,
  catalog: CatalogStore,
  room: RoomData,
  layout: FurnitureLayout,
): Promise<ValidateResult> {
  const usedIds = [...new Set(layout.placements.map((p) => p.catalogItemId).filter((id): id is string => Boolean(id)))];
  const result = await engine.post(ENGINE_VALIDATE_PATH, { room, layout, catalog: await catalog.getMany(usedIds) });

  const { violations, analysis } = (isObject(result) ? result : {}) as { violations?: unknown; analysis?: unknown };
  const ok =
    Array.isArray(violations) &&
    analysis !== undefined &&
    validateLayoutPart("violations", violations).valid &&
    validate("furniture-layout", { ...layout, analysis }).valid;
  if (!ok) throw unavailable(ENGINE_VALIDATE_PATH, "엔진 응답이 계약(docs/api.md 엔진 절)과 다릅니다");
  return { violations: violations as unknown[], analysis };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
