// M5-1 초대 링크·QR (docs/openapi.yaml social)
//   POST /rooms/:roomId/invites      주인(Bearer)만. 남의 방·없는 방·배치안 없는 방은 404 (rooms.ts 조회 규칙과 같게)
//   GET  /invites/:inviteToken       인증 없음. 없으면 404, 만료 410 EXPIRED_INVITE. 열 때마다 새 guestId
//   GET  /invites/:inviteToken/qr.png 인증 없음. 초대 url 을 담은 PNG (404/410 은 위와 같다)
//
// - layoutId 는 만들 때 방의 최신 배치안(updatedAt, 같으면 createdAt)으로 고정한다 — 요청 본문에는 layoutId 가 없다.
// - M0-3: 성공 응답 직후 invite_created(주인), invite_opened(GET /invites/:token, actor = 초대 토큰마다 고정 guest_...)를 남긴다.
// - url = PUBLIC_WEB_URL + /v/<inviteToken>, qrPngUrl = (PUBLIC_API_URL 또는 요청 Host) + /invites/<inviteToken>/qr.png
import { Router, type Request, type RequestHandler } from "express";
import QRCode from "qrcode";
import { currentUser, requireUser } from "../auth.js";
import type { Config } from "../config.js";
import { AppError } from "../errors.js";
import { MemoryEventStore, recordEvent, type EventStore } from "../events.js";
import { expiredInvite, isExpired, rejectGuest } from "../guest.js";
import { newId, nowIso } from "../ids.js";
import type { Invite, Store } from "../store.js";
import { guestActor } from "./postits.js";

export const DEFAULT_EXPIRES_IN = 604800; // 7일 (초)
export const MIN_EXPIRES_IN = 60;
/** JS Date 가 나타낼 수 있는 최대 시각(±8.64e15 ms) 안에 들도록 상한을 둔다 — 100년 */
const MAX_EXPIRES_IN = 100 * 365 * 24 * 3600;

export const QR_OPTIONS = { type: "png", margin: 2, width: 512 } as const;

export function invitesRouter(
  store: Store,
  config: Pick<Config, "publicWebUrl" | "publicApiUrl">,
  events: EventStore = new MemoryEventStore(),
): Router {
  const router = Router();

  router.post(
    "/rooms/:roomId/invites",
    rejectGuest,
    requireUser,
    handle(async (req, res) => {
      const user = currentUser(res);
      const { roomId } = req.params;
      const room = await store.getRoom(roomId);
      if (!room || room.ownerId !== user.userId) throw new AppError("NOT_FOUND", 404, "방을 찾을 수 없습니다", { roomId });
      const { permission, expiresIn } = parseCreateBody(req.body);

      const layouts = await store.listLayoutsByRoom(roomId);
      const latest = layouts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt))[0];
      if (!latest) {
        throw new AppError("NOT_FOUND", 404, "초대할 배치안이 없습니다. 배치안을 먼저 저장하세요", { roomId, reason: "NO_LAYOUT" });
      }

      const createdAt = nowIso();
      const invite: Invite = {
        inviteToken: newId("inv"),
        roomId,
        layoutId: latest.layoutId,
        permission,
        createdBy: user.userId,
        createdAt,
        expiresAt: new Date(Date.parse(createdAt) + expiresIn * 1000).toISOString(),
      };
      await store.createInvite(invite);
      res.status(201).json({
        inviteToken: invite.inviteToken,
        url: inviteUrl(config.publicWebUrl, invite.inviteToken),
        qrPngUrl: `${config.publicApiUrl ?? requestOrigin(req)}/invites/${invite.inviteToken}/qr.png`,
        expiresAt: invite.expiresAt,
      });
      recordEvent(events, {
        type: "invite_created",
        roomId,
        layoutId: invite.layoutId,
        actorId: user.userId,
        meta: { permission },
      });
    }),
  );

  router.get(
    "/invites/:inviteToken",
    handle(async (req, res) => {
      const invite = await liveInvite(store, req.params.inviteToken);
      res.json({ roomId: invite.roomId, layoutId: invite.layoutId, permission: invite.permission, guestId: newId("guest") });
      recordEvent(events, {
        type: "invite_opened",
        roomId: invite.roomId,
        layoutId: invite.layoutId,
        actorId: guestActor(invite.inviteToken).id,
        meta: { permission: invite.permission },
      });
    }),
  );

  router.get(
    "/invites/:inviteToken/qr.png",
    handle(async (req, res) => {
      const invite = await liveInvite(store, req.params.inviteToken);
      const png = await QRCode.toBuffer(inviteUrl(config.publicWebUrl, invite.inviteToken), QR_OPTIONS);
      res.type("image/png").set("Cache-Control", "private, max-age=300").send(png);
    }),
  );

  return router;
}

function inviteUrl(publicWebUrl: string, inviteToken: string): string {
  return `${publicWebUrl}/v/${encodeURIComponent(inviteToken)}`;
}

function requestOrigin(req: Request): string {
  return `${req.protocol}://${req.get("host")}`;
}

/** 없으면 404, 만료면 410 */
async function liveInvite(store: Store, inviteToken: string): Promise<Invite> {
  const invite = await store.getInvite(inviteToken);
  if (!invite) throw new AppError("NOT_FOUND", 404, "초대를 찾을 수 없습니다", { inviteToken });
  if (isExpired(invite)) throw expiredInvite();
  return invite;
}

/** openapi createInvite requestBody: { permission: view|postit, expiresIn?: 정수 ≥ 60 }, additionalProperties: false */
function parseCreateBody(body: unknown): { permission: Invite["permission"]; expiresIn: number } {
  const errors: { path: string; message: string }[] = [];
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    errors.push({ path: "/", message: "객체여야 합니다" });
  } else {
    const b = body as Record<string, unknown>;
    for (const key of Object.keys(b)) {
      if (key !== "permission" && key !== "expiresIn") errors.push({ path: `/${key}`, message: "모르는 필드입니다" });
    }
    if (b.permission !== "view" && b.permission !== "postit") {
      errors.push({ path: "/permission", message: '"view" 또는 "postit" 이어야 합니다' });
    }
    if (b.expiresIn !== undefined) {
      const e = b.expiresIn;
      if (typeof e !== "number" || !Number.isInteger(e) || e < MIN_EXPIRES_IN || e > MAX_EXPIRES_IN) {
        errors.push({ path: "/expiresIn", message: `${MIN_EXPIRES_IN}~${MAX_EXPIRES_IN} 사이 정수(초)여야 합니다` });
      }
    }
    if (!errors.length) {
      return { permission: b.permission as Invite["permission"], expiresIn: (b.expiresIn as number | undefined) ?? DEFAULT_EXPIRES_IN };
    }
  }
  throw new AppError("VALIDATION_FAILED", 400, "초대 요청 본문이 올바르지 않습니다", { errors });
}

/** Express 4 는 async 핸들러의 reject 를 잡지 않는다 → next(err) 로 넘긴다. */
function handle(fn: (...args: Parameters<RequestHandler>) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}
