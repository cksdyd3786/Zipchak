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
}

export const DEFAULTS = {
  PORT: 4000,
  CORS_ORIGIN: "http://localhost:5173",
  ENGINE_URL: "http://localhost:8000",
  PUBLIC_WEB_URL: "http://localhost:5173",
} as const;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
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
