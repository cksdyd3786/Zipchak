// M0-3 퍼널 이벤트
//   POST /events        웹이 직접 보내는 이벤트 (openapi logEvent). 로그인(Bearer)·게스트(X-Invite-Token)·익명 모두. 성공 202
//   GET  /admin/funnel  관리자만 (JWT 사용자의 이메일이 ADMIN_EMAILS 에 있을 때). openapi 에는 아직 없다 (PR "openapi 추가 제안")
//
// - 보낸 사람(actorId): 검증된 Bearer → user_..., 아니면 살아 있는 초대 토큰 → guest_<sha256 앞 26자>(포스트잇 author 와 같은 값),
//   둘 다 아니면 null. 토큰이 틀리거나 만료돼도 401 로 막지 않고 익명으로 기록한다 — 퍼널 기록은 화면 동작을 막지 않는다
//   (웹 logEvent 는 응답을 보지 않는다).
// - /admin/funnel: Bearer 없음 401. JWT 가 아니면(데모 Bearer 포함) 403, JWT 사용자의 이메일이 ADMIN_EMAILS 에 없으면 403.
import { Router, type Request, type RequestHandler } from "express";
import { authenticate, verifyAccessToken, type AuthSettings } from "../auth.js";
import { AppError } from "../errors.js";
import { buildEvent, EVENT_TYPES, type EventStore, type EventType, type TimeRange } from "../events.js";
import { isExpired } from "../guest.js";
import { validateBodyWith } from "../schema.js";
import type { Store } from "../store.js";
import type { UserStore } from "../users.js";
import { guestActor } from "./postits.js";

/** docs/openapi.yaml POST /events requestBody 그대로 */
export const EVENT_BODY_SCHEMA = {
  type: "object",
  required: ["type"],
  additionalProperties: false,
  properties: {
    type: { type: "string", enum: [...EVENT_TYPES] },
    roomId: { type: ["string", "null"] },
    layoutId: { type: ["string", "null"] },
    itemId: { type: ["string", "null"] },
    meta: { type: "object", additionalProperties: true },
  },
} as const;

interface EventBody {
  type: EventType;
  roomId?: string | null;
  layoutId?: string | null;
  itemId?: string | null;
  meta?: Record<string, unknown>;
}

/** Bearer 가 있고 검증되면 그 userId, 없거나 틀리면 undefined (던지지 않는다) */
export function optionalUserId(req: Request): string | undefined {
  if (!req.get("authorization")) return undefined;
  try {
    return authenticate(req).userId;
  } catch {
    return undefined;
  }
}

/** 이벤트를 보낸 사람: user_... / guest_... / null */
export async function actorIdOf(req: Request, store: Store): Promise<string | null> {
  const userId = optionalUserId(req);
  if (userId) return userId;
  const token = req.get("x-invite-token");
  if (!token) return null;
  const invite = await store.getInvite(token).catch(() => undefined);
  return invite && !isExpired(invite) ? guestActor(token).id : null;
}

export interface EventsRouterOptions {
  events: EventStore;
  store: Store;
  users: UserStore;
  adminEmails: string[];
}

export function eventsRouter({ events, store, users, adminEmails }: EventsRouterOptions): Router {
  const router = Router();

  router.post(
    "/events",
    validateBodyWith(EVENT_BODY_SCHEMA, "이벤트 본문이 올바르지 않습니다"),
    handle(async (req, res) => {
      const body = req.body as EventBody;
      await events.record(buildEvent({ ...body, actorId: await actorIdOf(req, store) }));
      res.status(202).end();
    }),
  );

  router.get(
    "/admin/funnel",
    requireAdmin(users, adminEmails),
    handle(async (req, res) => {
      const range = parseRange(req.query);
      res.json({
        from: range.from?.toISOString() ?? null,
        to: range.to?.toISOString() ?? null,
        steps: await events.funnel(range),
      });
    }),
  );

  return router;
}

/** JWT 사용자 + 이메일이 ADMIN_EMAILS 에 있어야 통과. 데모 Bearer 는 403 */
export function requireAdmin(users: UserStore, adminEmails: string[]): RequestHandler {
  const allowed = new Set(adminEmails.map((e) => e.toLowerCase()));
  return (req, _res, next) => {
    const match = /^Bearer\s+(\S+)\s*$/i.exec(req.get("authorization") ?? "");
    if (!match) return next(new AppError("UNAUTHORIZED", 401, "로그인이 필요합니다"));
    const settings = req.app.locals.auth as AuthSettings;
    const user = verifyAccessToken(match[1], settings.jwtSecret);
    if (!user) {
      // 데모 Bearer 로는 사용자가 정해져도 관리자가 될 수 없다 (이메일이 없다)
      try {
        authenticate(req);
      } catch (err) {
        return next(err);
      }
      return next(forbidden());
    }
    users
      .findById(user.userId)
      .then((record) => (record && allowed.has(record.email.toLowerCase()) ? next() : next(forbidden())))
      .catch(next);
  };
}

function forbidden(): AppError {
  return new AppError("FORBIDDEN", 403, "관리자만 볼 수 있습니다");
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * ?from=&to= → [from, to). 날짜만(YYYY-MM-DD, UTC)이면 from 은 그날 0시, to 는 **그날까지 포함**(다음 날 0시).
 * 시각(ISO 8601, Z 또는 오프셋 필수)이면 그대로 — to 는 제외.
 */
export function parseRange(query: Request["query"]): TimeRange {
  const errors: { path: string; message: string }[] = [];
  const one = (name: "from" | "to"): Date | undefined => {
    const raw = query[name];
    if (raw === undefined) return undefined;
    if (typeof raw !== "string" || !(DATE_ONLY.test(raw) || DATE_TIME.test(raw)) || Number.isNaN(Date.parse(raw))) {
      errors.push({ path: name, message: "YYYY-MM-DD 또는 ISO 8601 시각(Z·오프셋 포함)이어야 합니다" });
      return undefined;
    }
    const d = new Date(DATE_ONLY.test(raw) ? `${raw}T00:00:00.000Z` : raw);
    if (name === "to" && DATE_ONLY.test(raw)) d.setUTCDate(d.getUTCDate() + 1);
    return d;
  };
  const range: TimeRange = { from: one("from"), to: one("to") };
  if (range.from && range.to && range.from >= range.to) errors.push({ path: "to", message: "from 보다 뒤여야 합니다" });
  if (errors.length) throw new AppError("VALIDATION_FAILED", 400, "기간 파라미터가 잘못되었습니다", { in: "query", errors });
  return range;
}

/** Express 4 는 async 핸들러의 reject 를 잡지 않는다 → next(err) 로 넘긴다. */
function handle(fn: (...args: Parameters<RequestHandler>) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}
