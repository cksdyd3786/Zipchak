// 게스트 인증 (M5-1). 비로그인 게스트는 X-Invite-Token: <inviteToken> 으로 초대받은 방·배치안만 읽는다.
// 주인 인증(Bearer)은 auth.ts 를 그대로 쓴다 — 이 파일은 그 앞뒤에 붙는 미들웨어만 둔다.
//
// - requireUserOrGuest: GET /rooms/:roomId, GET /layouts/:layoutId 에만 붙인다.
//   Bearer 가 있으면 주인 규칙(requireUser), 없고 X-Invite-Token 이 있으면 게스트.
//   없는 토큰 401, 만료 410 EXPIRED_INVITE. 어느 방·배치안을 읽을 수 있는지는 라우트가 currentGuest 로 확인한다.
// - rejectGuest: 그 밖의 주인 전용 경로(쓰기 전부 + 목록 읽기) 앞에 붙인다. Bearer 없이 초대 토큰만 오면 403.
import type { RequestHandler, Response } from "express";
import { requireUser } from "./auth.js";
import { AppError } from "./errors.js";
import type { Invite, Store } from "./store.js";

const INVITE_HEADER = "x-invite-token";

function hasBearer(header: string | undefined): boolean {
  return /^Bearer\s+\S+\s*$/i.test(header ?? "");
}

/** 초대가 지금 만료되었는지 (expiresAt 시각부터 만료) */
export function isExpired(invite: Invite, now: number = Date.now()): boolean {
  return Date.parse(invite.expiresAt) <= now;
}

export function expiredInvite(): AppError {
  return new AppError("EXPIRED_INVITE", 410, "초대가 만료되었습니다");
}

export function requireUserOrGuest(store: Store): RequestHandler {
  return (req, res, next) => {
    const token = req.get(INVITE_HEADER);
    if (hasBearer(req.get("authorization")) || !token) return requireUser(req, res, next);
    store
      .getInvite(token)
      .then((invite) => {
        if (!invite) return next(new AppError("UNAUTHORIZED", 401, "초대 토큰이 올바르지 않습니다"));
        if (isExpired(invite)) return next(expiredInvite());
        res.locals.guest = invite;
        next();
      })
      .catch(next);
  };
}

/** Bearer 없이 초대 토큰만 온 요청 → 403 FORBIDDEN (게스트는 읽기 두 경로만 쓸 수 있다) */
export const rejectGuest: RequestHandler = (req, _res, next) => {
  if (req.get(INVITE_HEADER) && !hasBearer(req.get("authorization"))) {
    return next(new AppError("FORBIDDEN", 403, "초대받은 게스트는 할 수 없는 요청입니다"));
  }
  next();
};

/** requireUserOrGuest 를 지난 요청이 게스트면 그 초대, 주인이면 undefined */
export function currentGuest(res: Response): Invite | undefined {
  return res.locals.guest as Invite | undefined;
}
