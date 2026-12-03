// M5-2 3D 포스트잇 (docs/openapi.yaml social·internal)
//   POST /layouts/:layoutId/postits                     주인(Bearer) 또는 게스트(X-Invite-Token, permission=postit)
//   POST /layouts/:layoutId/postits/:postitId/preview   주인만. 제안대로 옮긴 배치를 엔진으로 검사 (저장 안 함)
//   POST /internal/postits                              실시간 서버(C)만. X-Internal-Token = REALTIME_INTERNAL_TOKEN
//
// - 포스트잇은 FurnitureLayout.postits[] 안에 저장한다 (별도 테이블 아님). postitId·createdAt·resolved=false 는 서버가 채운다.
// - author 는 서버가 정한다: 주인 { user, userId, displayName }, 게스트 { guest, "guest_" + sha256(inviteToken) 앞 26자, "손님" }.
//   초대 토큰마다 고정이라 새로고침해도 같은 사람이다. /internal 만 실시간 서버가 보낸 author 를 $defs/actor 로 검증해 쓴다.
// - 포스트잇을 붙여도 version 은 그대로, updatedAt 만 바뀐다. PUT 과는 Store(appendPostit·updateLayout)에서 서로 덮어쓰지 않는다.
// - 붙인 뒤 배치안 전체를 packages/schema 로 다시 검증한다.
// - M0-3: 붙이기 성공 응답 직후 postit_added 를 남긴다 (meta.via = api | realtime). 미리보기는 남기지 않는다.
import { createHash, timingSafeEqual } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { currentUser, requireUser } from "../auth.js";
import type { EngineClient } from "../engine.js";
import { AppError } from "../errors.js";
import { MemoryEventStore, recordEvent, type EventStore } from "../events.js";
import { currentGuest, rejectGuest, requireUserOrGuest } from "../guest.js";
import { newId, nowIso } from "../ids.js";
import { validateWithEngine } from "../layoutCheck.js";
import { validate, type SchemaIssue } from "../schema.js";
import type { Store } from "../store.js";
import type { Actor, FurnitureLayout, Postit } from "../types.js";
import { MemoryCatalogStore, loadCatalog, type CatalogStore } from "../catalog.js";

/** 클라이언트가 보내도 버리는 필드 (서버가 채운다) */
const SERVER_FIELDS = ["postitId", "createdAt", "resolved", "author"] as const;
export const GUEST_DISPLAY_NAME = "손님";
const INTERNAL_HEADER = "x-internal-token";

export function guestActor(inviteToken: string): Actor {
  const hash = createHash("sha256").update(inviteToken).digest("hex").slice(0, 26);
  return { type: "guest", id: `guest_${hash}`, displayName: GUEST_DISPLAY_NAME };
}

export interface PostitsRouterOptions {
  store: Store;
  engine: EngineClient;
  catalog?: CatalogStore;
  events?: EventStore;
}

export function postitsRouter({
  store,
  engine,
  catalog = new MemoryCatalogStore(loadCatalog()),
  events = new MemoryEventStore(),
}: PostitsRouterOptions): Router {
  const router = Router();

  router.post(
    "/layouts/:layoutId/postits",
    requireUserOrGuest(store),
    handle(async (req, res) => {
      const { layoutId } = req.params;
      const guest = currentGuest(res);
      let author: Actor;
      if (guest) {
        if (guest.permission !== "postit") throw forbidden("보기 전용 초대로는 포스트잇을 붙일 수 없습니다", { layoutId });
        if (guest.layoutId !== layoutId) throw forbidden("초대받은 배치안에만 포스트잇을 붙일 수 있습니다", { layoutId });
        author = guestActor(guest.inviteToken);
      } else {
        const user = currentUser(res);
        author = { type: "user", id: user.userId, displayName: user.displayName };
      }

      const layout = await store.getLayout(layoutId);
      if (!layout) throw layoutNotFound(layoutId);
      if (!guest) {
        const room = await store.getRoom(layout.roomId);
        if (!room || room.ownerId !== author.id) throw forbidden("배치안 주인만 포스트잇을 붙일 수 있습니다", { layoutId });
      }

      const postit = buildPostit(req.body, author);
      const saved = await savePostit(store, layout, postit);
      res.status(201).json(saved);
      recordEvent(events, postitEvent(layout, saved, "api"));
    }),
  );

  router.post(
    "/layouts/:layoutId/postits/:postitId/preview",
    rejectGuest,
    requireUser,
    handle(async (req, res) => {
      const { layoutId, postitId } = req.params;
      const layout = await store.getLayout(layoutId);
      if (!layout) throw layoutNotFound(layoutId);
      const room = await store.getRoom(layout.roomId);
      if (!room || room.ownerId !== currentUser(res).userId) throw forbidden("배치안 주인만 미리볼 수 있습니다", { layoutId });

      const postit = layout.postits.find((p) => p.postitId === postitId);
      if (!postit) throw new AppError("NOT_FOUND", 404, "포스트잇을 찾을 수 없습니다", { layoutId, postitId });
      if (postit.type !== "proposal" || !postit.proposal) {
        throw new AppError("VALIDATION_FAILED", 400, "제안 포스트잇만 미리볼 수 있습니다", { postitId, type: postit.type });
      }

      const { furnitureInstanceId, suggestedPosition, suggestedRotationDeg } = postit.proposal;
      if (!layout.placements.some((p) => p.instanceId === furnitureInstanceId)) {
        throw new AppError("VALIDATION_FAILED", 400, "제안한 가구가 배치안에 더 이상 없습니다", { postitId, furnitureInstanceId });
      }
      // 메모리에서만 만든다 — store 에 쓰지 않으니 원본 배치안·version 은 그대로다
      const moved: FurnitureLayout = {
        ...layout,
        placements: layout.placements.map((p) =>
          p.instanceId === furnitureInstanceId ? { ...p, position: { ...suggestedPosition }, rotationDeg: suggestedRotationDeg } : p,
        ),
      };
      const { violations, analysis } = await validateWithEngine(engine, catalog, room, moved);
      res.json({ previewLayout: { ...moved, analysis }, violations, analysis });
    }),
  );

  return router;
}

export interface InternalRouterOptions {
  store: Store;
  /** 비어 있으면 /internal/* 은 항상 401 */
  internalToken?: string;
  events?: EventStore;
}

export function internalRouter({ store, internalToken, events = new MemoryEventStore() }: InternalRouterOptions): Router {
  const router = Router();
  router.use("/internal", requireInternalToken(internalToken));

  router.post(
    "/internal/postits",
    handle(async (req, res) => {
      const body = req.body as { layoutId?: unknown; postit?: unknown } | undefined;
      if (typeof body?.layoutId !== "string" || !/^lay_/.test(body.layoutId) || !isObject(body.postit)) {
        throw new AppError("VALIDATION_FAILED", 400, "본문은 { layoutId: lay_..., postit: {...} } 이어야 합니다");
      }
      const layout = await store.getLayout(body.layoutId);
      if (!layout) throw layoutNotFound(body.layoutId);

      // 실시간 서버는 사용자 인증 헤더를 못 받으므로 author 는 본문 값을 쓴다 — 배치안 재검증 때 $defs/actor 로 검사된다
      const author = body.postit.author;
      if (author === undefined) {
        throw new AppError("VALIDATION_FAILED", 400, "postit.author 가 필요합니다", { errors: [{ path: "/postit/author", message: "필수" }] });
      }
      const postit = buildPostit(body.postit, author as Actor);
      const saved = await savePostit(store, layout, postit);
      res.status(201).json(saved);
      recordEvent(events, postitEvent(layout, saved, "realtime"));
    }),
  );
  router.post(
    "/internal/layouts/:layoutId/postits/:postitId/resolve",
    rejectGuest,
    requireUser,
    handle(async (req, res) => {
      const { layoutId, postitId } = req.params;
      const layout = await store.getLayout(layoutId);
      if (!layout) throw layoutNotFound(layoutId);
      const room = await store.getRoom(layout.roomId);
      if (!room || room.ownerId !== currentUser(res).userId) {
        throw forbidden("배치안 주인만 포스트잇을 해결할 수 있습니다", { layoutId });
      }
      const postit = await store.resolvePostit(layoutId, postitId, nowIso());
      if (!postit) throw new AppError("NOT_FOUND", 404, "포스트잇을 찾을 수 없습니다", { layoutId, postitId });
      res.json(postit);
    }),
  );
  return router;
}

function postitEvent(layout: FurnitureLayout, postit: Postit, via: "api" | "realtime") {
  return {
    type: "postit_added" as const,
    roomId: layout.roomId,
    layoutId: layout.layoutId,
    actorId: postit.author.id,
    meta: { postitId: postit.postitId, postitType: postit.type, via },
  };
}

function requireInternalToken(expected: string | undefined): RequestHandler {
  const expectedBuf = expected ? Buffer.from(expected) : undefined;
  return (req, _res, next) => {
    const given = req.get(INTERNAL_HEADER);
    if (!expectedBuf || !given) return next(unauthorized());
    const givenBuf = Buffer.from(given);
    // 길이가 다르면 timingSafeEqual 이 throw 하므로 먼저 거른다 (길이만 새어 나간다)
    if (givenBuf.length !== expectedBuf.length || !timingSafeEqual(givenBuf, expectedBuf)) return next(unauthorized());
    next();
  };
}

/** 본문 → 포스트잇. 서버 필드는 버리고 채운다. 모르는 필드는 남겨서 스키마 검증에서 400 이 나게 한다. */
function buildPostit(body: unknown, author: Actor): Postit {
  if (!isObject(body)) throw new AppError("VALIDATION_FAILED", 400, "본문은 객체여야 합니다");
  const rest = { ...body };
  for (const key of SERVER_FIELDS) delete rest[key];
  return { ...rest, postitId: newId("pin"), author, createdAt: nowIso(), resolved: false } as Postit;
}

/** 검증(스키마 + 제안 가구 존재) 후 저장. 저장된 포스트잇을 돌려준다. */
async function savePostit(store: Store, layout: FurnitureLayout, postit: Postit): Promise<Postit> {
  const index = layout.postits.length;
  const prefix = `/postits/${index}`;
  const check = validate("furniture-layout", { ...layout, postits: [...layout.postits, postit] });
  if (!check.valid) {
    // 새 포스트잇의 오류만 보여 준다. 경로는 포스트잇 기준 (/text, /anchor/point ...)
    const own = check.errors.filter((e) => e.path === prefix || e.path.startsWith(prefix + "/"));
    const errors: SchemaIssue[] = (own.length ? own : check.errors).map((e) => ({ ...e, path: e.path.slice(prefix.length) || "/" }));
    throw new AppError("VALIDATION_FAILED", 400, "포스트잇이 스키마에 맞지 않습니다", { schema: "Postit", errors });
  }
  if (postit.type === "proposal" && postit.proposal) {
    const id = postit.proposal.furnitureInstanceId;
    if (!layout.placements.some((p) => p.instanceId === id)) {
      throw new AppError("VALIDATION_FAILED", 400, "제안한 가구가 배치안에 없습니다", {
        errors: [{ path: "/proposal/furnitureInstanceId", message: `배치안에 없는 가구입니다: ${id}` }],
      });
    }
  }
  const anchoredToFurniture = postit.anchor.targetType === "furniture";
  if (anchoredToFurniture && !layout.placements.some((p) => p.instanceId === postit.anchor.furnitureInstanceId)) {
    throw new AppError("VALIDATION_FAILED", 400, "포스트잇을 붙일 가구가 배치안에 없습니다");
  }
  const expectedVersion = anchoredToFurniture || postit.type === "proposal" ? layout.version : undefined;
  const saved = await store.appendPostit(layout.layoutId, postit, nowIso(), expectedVersion);
  if (!saved) {
    const latest = await store.getLayout(layout.layoutId);
    if (!latest) throw layoutNotFound(layout.layoutId);
    throw new AppError("VERSION_CONFLICT", 409, "배치안이 바뀌었습니다. 새로고침 후 다시 붙여 주세요.", { serverVersion: latest.version });
  }
  return postit;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function layoutNotFound(layoutId: string): AppError {
  return new AppError("NOT_FOUND", 404, "배치안을 찾을 수 없습니다", { layoutId });
}

function forbidden(message: string, details: Record<string, unknown>): AppError {
  return new AppError("FORBIDDEN", 403, message, details);
}

function unauthorized(): AppError {
  return new AppError("UNAUTHORIZED", 401, "내부 토큰이 올바르지 않습니다");
}

/** Express 4 는 async 핸들러의 reject 를 잡지 않는다 → next(err) 로 넘긴다. */
function handle(fn: (...args: Parameters<RequestHandler>) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}
