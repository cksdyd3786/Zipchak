// 환경변수 → 설정. 비밀 값은 .env 에만 둔다 (.env.example 참고).

export interface Config {
  port: number;
  /** CORS_ORIGIN 을 쉼표로 나눈 목록 */
  corsOrigins: string[];
  /** 끝의 / 를 뺀 엔진(D) 주소 */
  engineUrl: string;
  /** 끝의 / 를 뺀 웹(B) 주소. 초대 링크 = <publicWebUrl>/v/<inviteToken> */
  publicWebUrl: string;
  /** 끝의 / 를 뺀 이 API 의 공개 주소 (qrPngUrl 앞부분). 없으면 요청의 Host 로 만든다 */
  publicApiUrl?: string;
  /** 실시간 서버(C) → /internal/* 공유 비밀. 비어 있으면 /internal/* 은 항상 401 (M5-2) */
  realtimeInternalToken?: string;
  /** PostgreSQL 주소. 있으면 Prisma, 없으면 메모리 저장소 (src/db.ts) */
  databaseUrl?: string;
  /** JWT HS256 서명 비밀 (M0-1). production 에서는 필수 */
  jwtSecret: string;
  /** JWT 유효 기간 (jsonwebtoken expiresIn 형식, 예: "7d", "12h") */
  jwtExpiresIn: string;
  /** JWT 검증에 실패한 Bearer 를 예전 임시 규칙(userFromToken)으로 받아 줄지. 웹·iOS 의 "Bearer demo" 용 */
  allowDemoAuth: boolean;
  /** GET /admin/funnel 을 볼 수 있는 이메일 (ADMIN_EMAILS 쉼표 구분, 소문자). 비면 아무도 못 본다 (M0-3) */
  adminEmails: string[];
}

export const DEFAULTS = {
  PORT: 4000,
  CORS_ORIGIN: "http://localhost:5173",
  ENGINE_URL: "http://localhost:8000",
  PUBLIC_WEB_URL: "http://localhost:5173",
  JWT_EXPIRES_IN: "7d",
} as const;

/** 개발에서 JWT_SECRET 이 없을 때만 쓴다. production 에서는 서버가 뜨지 않는다 */
const DEV_JWT_SECRET = "zipchak-dev-only-jwt-secret";
let warnedDevSecret = false;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === "production";
  let jwtSecret = env.JWT_SECRET;
  if (!jwtSecret) {
    if (production) throw new Error("NODE_ENV=production 에서는 JWT_SECRET 이 필요합니다 (.env)");
    if (!warnedDevSecret) {
      console.warn("[api] JWT_SECRET 이 없어 개발용 기본값을 씁니다. 배포 전에 .env 에 JWT_SECRET 을 넣으세요.");
      warnedDevSecret = true;
    }
    jwtSecret = DEV_JWT_SECRET;
  }
  return {
    jwtSecret,
    jwtExpiresIn: env.JWT_EXPIRES_IN || DEFAULTS.JWT_EXPIRES_IN,
    allowDemoAuth: parseBool("ALLOW_DEMO_AUTH", env.ALLOW_DEMO_AUTH, !production),
    adminEmails: (env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    ...(env.DATABASE_URL ? { databaseUrl: env.DATABASE_URL } : {}),
    port: parsePort(env.PORT),
    corsOrigins: (env.CORS_ORIGIN || DEFAULTS.CORS_ORIGIN)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    engineUrl: parseUrl("ENGINE_URL", env.ENGINE_URL || DEFAULTS.ENGINE_URL).replace(/\/+$/, ""),
    publicWebUrl: parseUrl("PUBLIC_WEB_URL", env.PUBLIC_WEB_URL || DEFAULTS.PUBLIC_WEB_URL).replace(/\/+$/, ""),
    ...(env.REALTIME_INTERNAL_TOKEN ? { realtimeInternalToken: env.REALTIME_INTERNAL_TOKEN } : {}),
    ...(env.PUBLIC_API_URL ? { publicApiUrl: parseUrl("PUBLIC_API_URL", env.PUBLIC_API_URL).replace(/\/+$/, "") } : {}),
  };
}

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw === "") return DEFAULTS.PORT;
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || port > 65535) throw new Error(`PORT 값이 잘못되었습니다: "${raw}" (0~65535 정수)`);
  return port;
}

function parseUrl(name: string, raw: string): string {
  try {
    new URL(raw);
  } catch {
    throw new Error(`${name} 값이 URL이 아닙니다: "${raw}"`);
  }
  return raw;
}

function parseBool(name: string, raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw === "") return fallback;
  if (/^(true|1)$/i.test(raw)) return true;
  if (/^(false|0)$/i.test(raw)) return false;
  throw new Error(`${name} 값이 잘못되었습니다: "${raw}" (true/false)`);
}
