// M2-1 엔진 프록시 — GET /questions, POST /rooms/:roomId/recommend (docs/openapi.yaml)
//
// - 방 찾기(findRoom): 템플릿(fixtures/templates)이면 인증 없이 그대로. 아니면 저장된 방(POST /rooms, M0-2) 중 Bearer 사용자의 방만 —
//   남의 방·없는 방·토큰 없음은 404, 토큰이 있는데 틀리면 401. app.ts 가 savedOrTemplateLookup 을 넘긴다.
// - 추천 결과는 아직 저장하지 않고 돌려주기만 한다.
// - M0-3: 추천 성공 응답 직후 questions_answered(meta.answers)·recommend_viewed(meta.layouts 개수)를 남긴다. actor 는 검증된 Bearer 사용자, 없으면 null.
// - 엔진이 죽으면 502 ENGINE_UNAVAILABLE. "템플릿별 기본 배치안" 폴백은 기본 배치안 데이터가 생기면 붙인다.
import { Router, type RequestHandler } from "express";
import { authenticate, type AuthUser } from "../auth.js";
import { unavailable, type EngineClient } from "../engine.js";
import { AppError } from "../errors.js";
import { MemoryEventStore, recordEvent, type EventStore } from "../events.js";
import { formatIssues, validate } from "../schema.js";
import type { Store } from "../store.js";
import type { RoomData } from "../types.js";
import { MemoryCatalogStore, loadCatalog, type CatalogStore } from "../catalog.js";
import { optionalUserId } from "./events.js";
import { loadTemplates } from "./templates.js";

/** openapi components/schemas/Weights 의 키 (소프트 점수 6항목) */
export const WEIGHT_KEYS = ["circulation", "daylight", "monitorGlare", "openness", "storageAccess", "bedPlacement"] as const;

export interface QuestionList {
  questions: { id: string; text: string; options: { id: string; label: string }[] }[];
}

export interface RecommendBody {
  answers: Record<string, string>;
  weights?: Record<string, number>;
  budget?: number | null;
}

/**
 * roomId → 엔진에 넘길 방. 없으면(또는 볼 수 없으면) undefined → 404.
 * currentUser() 는 필요할 때만 부른다 — Authorization 이 없으면 undefined, 있으면 검증해서 틀리면 401 을 던진다.
 */
export type FindRoom = (roomId: string, currentUser: () => AuthUser | undefined) => RoomData | undefined | Promise<RoomData | undefined>;

export interface RecommendRouterOptions {
  engine: EngineClient;
  findRoom?: FindRoom;
  /** 엔진에 넘길 카탈로그 (status = available 만). DATABASE_URL 이 있으면 catalog_items, 없으면 fixture */
  catalog?: CatalogStore;
  events?: EventStore;
}

export function recommendRouter({
  engine,
  findRoom,
  catalog = new MemoryCatalogStore(loadCatalog()),
  events = new MemoryEventStore(),
}: RecommendRouterOptions): Router {
  const lookup = findRoom ?? templateLookup(loadTemplates());
  const router = Router();

  router.get(
    "/questions",
    asyncHandler(async (_req, res) => {
      res.json(toQuestionList(await engine.get("/v1/questions")));
    }),
  );

  router.post(
    "/rooms/:roomId/recommend",
    asyncHandler(async (req, res) => {
      const body = parseRecommendBody(req.body);
      const room = await lookup(req.params.roomId, () => (req.get("authorization") ? authenticate(req) : undefined));
      if (!room) throw new AppError("NOT_FOUND", 404, "방을 찾을 수 없습니다", { roomId: req.params.roomId });

      const result = await engine.post("/v1/layouts:recommend", { room, ...body, catalog: await catalog.list() });
      const layouts = checkLayouts(result);
      res.json(layouts);
      const actorId = optionalUserId(req) ?? null;
      recordEvent(events, { type: "questions_answered", roomId: room.roomId, actorId, meta: { answers: body.answers } });
      recordEvent(events, { type: "recommend_viewed", roomId: room.roomId, actorId, meta: { layouts: layouts.length } });
    }),
  );
  return router;
}

export function templateLookup(templates: RoomData[]): FindRoom {
  const byId = new Map(templates.map((t) => [t.roomId, t]));
  return (roomId) => byId.get(roomId);
}

/** 템플릿 먼저, 아니면 저장된 방 중 요청한 사용자의 방만 (남의 방은 없는 방처럼 undefined → 404) */
export function savedOrTemplateLookup(store: Store, templates: RoomData[] = loadTemplates()): FindRoom {
  const fromTemplates = templateLookup(templates);
  return async (roomId, currentUser) => {
    const template = fromTemplates(roomId, currentUser);
    if (template) return template;
    const user = currentUser();
    if (!user) return undefined;
    const room = await store.getRoom(roomId);
    return room && room.ownerId === user.userId ? room : undefined;
  };
}

/**
 * 엔진 GET /v1/questions → openapi QuestionList.
 * 엔진은 { [qid]: { label, options: { [optionId]: label } } } 모양으로 준다.
 * 엔진이 이미 { questions: [...] } 로 주면 그대로 검사만 한다.
 */
export function toQuestionList(data: unknown): QuestionList {
  const path = "/v1/questions";
  const bad = (why: string) => unavailable(path, `엔진 질문 목록이 올바르지 않습니다: ${why}`);
  if (!isObject(data)) throw bad("객체가 아님");

  let questions: QuestionList["questions"];
  if (Array.isArray(data.questions)) {
    questions = data.questions as QuestionList["questions"];
  } else {
    questions = Object.entries(data).map(([id, q]) => {
      if (!isObject(q) || typeof q.label !== "string" || !isObject(q.options)) throw bad(`${id} 형식`);
      const options = Object.entries(q.options).map(([optionId, label]) => {
        if (typeof label !== "string") throw bad(`${id}.${optionId} 라벨`);
        return { id: optionId, label };
      });
      return { id, text: q.label, options };
    });
  }

  if (questions.length < 3 || questions.length > 5) throw bad(`질문 ${questions.length}개 (3~5개여야 함)`);
  for (const q of questions) {
    const ok =
      isObject(q) &&
      typeof q.id === "string" &&
      typeof q.text === "string" &&
      Array.isArray(q.options) &&
      q.options.length > 0 &&
      q.options.every((o) => isObject(o) && typeof o.id === "string" && typeof o.label === "string");
    if (!ok) throw bad(`${isObject(q) ? String(q.id) : "?"} 형식`);
  }
  return { questions };
}

/** openapi recommendLayouts requestBody. 틀린 곳을 모아 400 VALIDATION_FAILED. */
export function parseRecommendBody(body: unknown): RecommendBody {
  const errors: { path: string; message: string }[] = [];
  if (!isObject(body)) {
    throw new AppError("VALIDATION_FAILED", 400, "추천 요청 본문이 잘못되었습니다", {
      in: "body",
      errors: [{ path: "/", message: "객체여야 합니다" }],
    });
  }

  for (const key of Object.keys(body)) {
    if (!["answers", "weights", "budget"].includes(key)) errors.push({ path: `/${key}`, message: "모르는 필드입니다" });
  }

  const parsed: RecommendBody = { answers: {} };
  if (!isObject(body.answers)) {
    errors.push({ path: "/answers", message: "질문 id → 선택지 id 객체여야 합니다" });
  } else {
    for (const [qid, option] of Object.entries(body.answers)) {
      if (typeof option !== "string") errors.push({ path: `/answers/${qid}`, message: "문자열이어야 합니다" });
    }
    parsed.answers = body.answers as Record<string, string>;
  }

  if (body.weights !== undefined) {
    if (!isObject(body.weights)) {
      errors.push({ path: "/weights", message: "객체여야 합니다" });
    } else {
      for (const [key, value] of Object.entries(body.weights)) {
        if (!(WEIGHT_KEYS as readonly string[]).includes(key)) {
          errors.push({ path: `/weights/${key}`, message: `다음 중 하나여야 합니다: ${WEIGHT_KEYS.join(", ")}` });
        } else if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
          errors.push({ path: `/weights/${key}`, message: "0 이상의 숫자여야 합니다" });
        }
      }
      parsed.weights = body.weights as Record<string, number>;
    }
  }

  if (body.budget !== undefined) {
    if (body.budget === null || (Number.isSafeInteger(body.budget) && (body.budget as number) >= 0)) {
      parsed.budget = body.budget as number | null;
    } else {
      errors.push({ path: "/budget", message: "0 이상의 정수 또는 null 이어야 합니다" });
    }
  }

  if (errors.length) throw new AppError("VALIDATION_FAILED", 400, "추천 요청 본문이 잘못되었습니다", { in: "body", errors });
  return parsed;
}

/** 엔진 { layouts, partial } → FurnitureLayout[] (최대 3개). 스키마에 안 맞으면 502. */
export function checkLayouts(result: unknown): unknown[] {
  const path = "/v1/layouts:recommend";
  const layouts = isObject(result) ? result.layouts : undefined;
  if (!Array.isArray(layouts)) throw unavailable(path, "엔진 응답에 layouts 배열이 없습니다");

  const picked = layouts.slice(0, 3);
  const problems = picked.flatMap((layout, i) => {
    const r = validate("furniture-layout", layout);
    return r.valid ? [] : [`[${i}]\n${formatIssues(r.errors)}`];
  });
  if (problems.length) {
    console.error(`[api] 엔진 배치안이 FurnitureLayout 스키마에 맞지 않습니다:\n${problems.join("\n")}`);
    throw unavailable(path, "엔진 배치안이 FurnitureLayout 스키마에 맞지 않습니다", { invalid: problems.length });
  }
  return picked;
}

/** Express 4 는 async 핸들러의 reject 를 잡지 않는다 → next(err) 로 넘긴다. */
function asyncHandler(fn: (...args: Parameters<RequestHandler>) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
