// 주인 인증 (M0-1). Authorization: Bearer <JWT> 를 HS256 으로 검증한다.
// - 토큰이 없으면 401 UNAUTHORIZED
// - JWT 검증 성공 → 그 사용자 (sub = userId, name = displayName)
// - 실패했을 때 ALLOW_DEMO_AUTH=true 면 예전 임시 규칙(userFromToken)으로 받아 준다 — 웹·iOS 의 "Bearer demo" 용.
//   단, 실제 사용자 ID 모양(user_+ULID) 토큰은 사칭 방지로 항상 401. false 면 401. 기본값: production=false, 그 밖=true (config.ts)
// 게스트(X-Invite-Token)는 guest.ts 가 따로 처리한다.
import { createHash } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import jwt from "jsonwebtoken";
import type { Config } from "./config.js";
import { AppError } from "./errors.js";

export interface AuthUser {
  userId: string;
  displayName: string;
}

/** 실제 가입 사용자 ID 모양 (user_ + ULID). 데모 규칙으로는 받지 않는다 — 게스트가 RoomData.ownerId 로 사칭하는 것을 막는다 */
const REAL_USER_ID = /^user_[0-9A-HJKMNP-TV-Z]{26}$/;

/** createApp 이 app.locals.auth 에 넣는다 */
export type AuthSettings = Pick<Config, "jwtSecret" | "allowDemoAuth">;

/** 임시 규칙 (ALLOW_DEMO_AUTH=true 일 때만): "user_..." 이면 그대로, 짧은 영숫자면 "user_<토큰>", 그 밖은 해시 */
export function userFromToken(token: string): AuthUser {
  if (token.startsWith("user_")) return { userId: token, displayName: token };
  if (/^[A-Za-z0-9_-]{1,40}$/.test(token)) return { userId: `user_${token}`, displayName: token };
  const hash = createHash("sha256").update(token).digest("hex").slice(0, 16);
  return { userId: `user_${hash}`, displayName: `user_${hash}` };
}

export function signAccessToken(user: AuthUser, config: Pick<Config, "jwtSecret" | "jwtExpiresIn">): string {
  return jwt.sign({ name: user.displayName }, config.jwtSecret, {
    algorithm: "HS256",
    subject: user.userId,
    expiresIn: config.jwtExpiresIn as jwt.SignOptions["expiresIn"],
  });
}

/** 서명·만료·sub 모양까지 맞으면 사용자, 아니면 undefined */
export function verifyAccessToken(token: string, secret: string): AuthUser | undefined {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (typeof payload !== "object" || typeof payload.sub !== "string" || !payload.sub.startsWith("user_")) return undefined;
    const name = typeof payload.name === "string" ? payload.name : payload.sub;
    return { userId: payload.sub, displayName: name };
  } catch {
    return undefined;
  }
}

/** Bearer 토큰이 없거나 검증에 실패하면 401. 통과하면 res.locals.user 에 넣는다. */
export const requireUser: RequestHandler = (req, res, next) => {
  try {
    res.locals.user = authenticate(req);
    next();
  } catch (err) {
    next(err);
  }
};

/** requireUser 와 같은 규칙으로 요청의 Bearer 를 검증한다. 없거나 틀리면 401 AppError 를 던진다 (미들웨어 밖에서 필요할 때만 확인하는 경로용) */
export function authenticate(req: Request): AuthUser {
  const header = req.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match) throw new AppError("UNAUTHORIZED", 401, "로그인이 필요합니다");
  const settings = req.app.locals.auth as AuthSettings | undefined;
  if (!settings) throw new Error("app.locals.auth 가 없습니다 (createApp 으로 만든 앱이 아님)");
  const user =
    verifyAccessToken(match[1], settings.jwtSecret) ?? (settings.allowDemoAuth && !REAL_USER_ID.test(match[1]) ? userFromToken(match[1]) : undefined);
  if (!user) throw new AppError("UNAUTHORIZED", 401, "로그인 토큰이 올바르지 않거나 만료되었습니다");
  return user;
}

export function currentUser(res: Response): AuthUser {
  const user = res.locals.user as AuthUser | undefined;
  if (!user) throw new AppError("UNAUTHORIZED", 401, "로그인이 필요합니다");
  return user;
}
