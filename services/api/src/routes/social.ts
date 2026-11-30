import { Router, type RequestHandler } from "express";
import QRCode from "qrcode";
import { currentUser, requireUser } from "../auth.js";
import { AppError } from "../errors.js";
import { unavailable, type EngineClient } from "../engine.js";
import { newId, nowIso, ulid } from "../ids.js";
import { validate } from "../schema.js";
import type { Store } from "../store.js";
import type { FurnitureLayout, RoomData, MarketFurnitureItem } from "../types.js";

type Invite = { roomId: string; layoutId: string; permission: "view" | "postit"; guestId: string; expiresAt: string };
type Placement = { instanceId: string; locked: boolean };
type Note = {
  postitId: string;
  type: "guestbook" | "proposal";
  anchor: { targetType: string; targetId: string | null; furnitureInstanceId?: string };
  resolved: boolean;
  proposal?: { furnitureInstanceId: string; suggestedPosition: { x: number; z: number }; suggestedRotationDeg: number };
};

const handle = (fn: (...args: Parameters<RequestHandler>) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { void fn(req, res, next).catch(next); };
const hasInvite: RequestHandler = (req, _res, next) => {
  if (req.get("X-Invite-Token")) next();
  else next("route");
};
const missing = () => new AppError("NOT_FOUND", 404, "방, 배치안 또는 포스트잇을 찾을 수 없습니다");
const forbidden = () => new AppError("FORBIDDEN", 403, "이 작업을 할 수 있는 권한이 없습니다");
const invalid = (message: string) => new AppError("VALIDATION_FAILED", 400, message);
const placements = (layout: FurnitureLayout) => layout.placements as Placement[];

function checkAnchor(note: Note, room: RoomData, layout: FurnitureLayout) {
  const anchor = note.anchor;
  const item = placements(layout).find(({ instanceId }) => instanceId === anchor.furnitureInstanceId);
  const exists = anchor.targetType === "furniture" ? Boolean(item)
    : anchor.targetType === "floor" ? anchor.targetId === null
    : (anchor.targetType === "wall" ? room.walls : room.openings) instanceof Array
      && ((anchor.targetType === "wall" ? room.walls : room.openings) as { id: string }[]).some(({ id }) => id === anchor.targetId);
  if (!exists) throw invalid("포스트잇을 붙일 위치가 없습니다");
  if (note.type === "proposal" && (!item || item.locked || anchor.targetType !== "furniture" ||
    note.proposal?.furnitureInstanceId !== item.instanceId)) {
    throw invalid("이 가구에는 배치 제안을 남길 수 없습니다");
  }
}

export function socialRouter({ store, engine, webUrl, catalog }: {
  store: Store; engine: EngineClient; webUrl: string; catalog?: MarketFurnitureItem[];
}): Router {
  const router = Router();
  const invites = new Map<string, Invite>();

  async function getLayout(layoutId: string) {
    const layout = await store.getLayout(layoutId);
    const room = layout && await store.getRoom(layout.roomId);
    if (!layout || !room) throw missing();
    return { layout, room };
  }

  function getInvite(token: string, resource?: { roomId?: string; layoutId?: string }) {
    const invite = invites.get(token);
    if (!invite || (resource?.roomId && resource.roomId !== invite.roomId) ||
      (resource?.layoutId && resource.layoutId !== invite.layoutId)) throw missing();
    if (Date.parse(invite.expiresAt) <= Date.now()) {
      throw new AppError("EXPIRED_INVITE", 410, "초대 링크가 만료되었습니다");
    }
    return invite;
  }

  router.post("/rooms/:roomId/invites", requireUser, handle(async (req, res) => {
    const room = await store.getRoom(req.params.roomId);
    if (!room) throw missing();
    if (room.ownerId !== currentUser(res).userId) throw forbidden();
    const { permission, expiresIn = 604800 } = req.body ?? {};
    if ((permission !== "view" && permission !== "postit") || !Number.isSafeInteger(expiresIn) ||
      expiresIn < 60 || !Number.isFinite(new Date(Date.now() + expiresIn * 1000).getTime())) throw invalid("초대 권한 또는 만료 시간이 올바르지 않습니다");
    const layouts = await store.listLayoutsByRoom(room.roomId);
    const layout = layouts.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (!layout) throw missing();

    const inviteToken = `inv_${ulid()}`;
    const url = new URL(`/v/${inviteToken}`, webUrl).toString();
    const qrPngUrl = await QRCode.toDataURL(url);
    const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();
    invites.set(inviteToken, { roomId: room.roomId, layoutId: layout.layoutId, permission, guestId: `guest_${ulid()}`, expiresAt });
    res.status(201).json({ inviteToken, url, qrPngUrl, expiresAt });
  }));

  router.get("/invites/:token", handle(async (req, res) => {
    const { roomId, layoutId, permission, guestId } = getInvite(req.params.token);
    res.json({ roomId, layoutId, permission, guestId });
  }));

  router.get("/rooms/:roomId", hasInvite, handle(async (req, res) => {
    const invite = getInvite(req.get("X-Invite-Token")!, { roomId: req.params.roomId });
    const room = await store.getRoom(invite.roomId);
    if (!room) throw missing();
    res.json(room);
  }));

  router.get("/layouts/:layoutId", hasInvite, handle(async (req, res) => {
    getInvite(req.get("X-Invite-Token")!, { layoutId: req.params.layoutId });
    res.json((await getLayout(req.params.layoutId)).layout);
  }));

  router.post("/layouts/:layoutId/postits", (req, res, next) => {
    if (req.get("X-Invite-Token")) next();
    else requireUser(req, res, next);
  }, handle(async (req, res) => {
    const { layoutId } = req.params;
    const inviteToken = req.get("X-Invite-Token");
    const invite = inviteToken ? getInvite(inviteToken, { layoutId }) : undefined;
    if (invite && invite.permission !== "postit") throw forbidden();
    const user = invite ? undefined : currentUser(res);
    const author = invite ? { type: "guest", id: invite.guestId, displayName: "게스트" }
      : { type: "user", id: user!.userId, displayName: user!.displayName };
    const { type, text, color, anchor, proposal } = req.body ?? {};
    if (typeof text !== "string" || !text.trim() || (type === "guestbook" && proposal != null)) {
      throw invalid("포스트잇 내용을 확인해 주세요");
    }
    const postit = { postitId: newId("pin"), type, text: text.trim(), color, anchor, proposal, author, resolved: false, createdAt: nowIso() };

    for (let attempt = 0; attempt < 5; attempt++) {
      const { layout, room } = await getLayout(layoutId);
      if (user && room.ownerId !== user.userId) throw forbidden();
      const next = { ...layout, version: layout.version + 1, updatedAt: nowIso(), postits: [...layout.postits, postit] };
      const checked = validate("furniture-layout", next);
      if (!checked.valid) throw new AppError("VALIDATION_FAILED", 400, "포스트잇 본문이 올바르지 않습니다", { errors: checked.errors });
      checkAnchor(postit as Note, room, layout);
      if ("layout" in await store.updateLayout(next, layout.version)) {
        res.status(201).json(postit);
        return;
      }
    }
    throw new AppError("VERSION_CONFLICT", 409, "배치안이 변경되었습니다. 다시 시도해 주세요");
  }));

  router.post("/layouts/:layoutId/postits/:postitId/preview", requireUser, handle(async (req, res) => {
    const { layout, room } = await getLayout(req.params.layoutId);
    if (room.ownerId !== currentUser(res).userId) throw forbidden();
    const note = (layout.postits as Note[]).find(({ postitId }) => postitId === req.params.postitId);
    if (!note) throw missing();
    if (note.resolved || !note.proposal) throw invalid("배치 제안 포스트잇만 검사할 수 있습니다");
    checkAnchor(note, room, layout);
    const { furnitureInstanceId, suggestedPosition, suggestedRotationDeg } = note.proposal;
    const previewLayout = {
      ...layout,
      placements: placements(layout).map((item) => item.instanceId === furnitureInstanceId
        ? { ...item, position: suggestedPosition, rotationDeg: suggestedRotationDeg } : item),
    };
    const path = "/v1/layouts:validate";
    const result = await engine.post(path, { room, layout: previewLayout, catalog }) as { violations?: unknown; analysis?: unknown } | null;
    if (!result || !Array.isArray(result.violations) || !result.analysis ||
      !validate("furniture-layout", { ...previewLayout, analysis: result.analysis }).valid) {
      throw unavailable(path, "배치 검사 결과가 올바르지 않습니다");
    }
    res.json({ previewLayout, violations: result.violations, analysis: result.analysis });
  }));

  return router;
}
