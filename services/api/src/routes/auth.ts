// M0-1 POST /auth/login — 이메일+비밀번호. 처음 보는 이메일이면 그 자리에서 가입시키고 로그인한다.
// 계약: docs/openapi.yaml /auth/login (카카오 분기는 구현하지 않는다 → 400)
import bcrypt from "bcryptjs";
import { Router } from "express";
import { signAccessToken } from "../auth.js";
import type { Config } from "../config.js";
import { AppError } from "../errors.js";
import { newId, nowIso } from "../ids.js";
import { validateBodyWith } from "../schema.js";
import type { UserRecord, UserStore } from "../users.js";

const BCRYPT_ROUNDS = 10;

const LOGIN_SCHEMA = {
  type: "object",
  required: ["email", "password"],
  additionalProperties: false,
  properties: {
    email: { type: "string", format: "email" },
    password: { type: "string", minLength: 8, maxLength: 72 }, // bcrypt 는 72바이트까지만 본다
  },
} as const;

const toUser = (u: UserRecord) => ({ userId: u.userId, displayName: u.displayName, email: u.email });

export function authRouter(users: UserStore, config: Pick<Config, "jwtSecret" | "jwtExpiresIn">): Router {
  const router = Router();
  router.post("/auth/login", validateBodyWith(LOGIN_SCHEMA), async (req, res, next) => {
    try {
      const email = (req.body.email as string).trim().toLowerCase();
      const password = req.body.password as string;
      let user = await users.findByEmail(email);
      if (!user) {
        user = await users.createIfAbsent({
          userId: newId("user"),
          email,
          passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
          displayName: email.split("@")[0],
          createdAt: nowIso(),
        });
      }
      if (!(await bcrypt.compare(password, user.passwordHash))) {
        throw new AppError("INVALID_CREDENTIALS", 401, "이메일 또는 비밀번호가 올바르지 않습니다");
      }
      const accessToken = signAccessToken({ userId: user.userId, displayName: user.displayName }, config);
      res.json({ accessToken, user: toUser(user) });
    } catch (e) {
      next(e);
    }
  });
  return router;
}
