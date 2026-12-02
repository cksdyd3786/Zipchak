// PostgreSQL 주소 도우미 (M0-2). 값 자체는 로그에 남기지 않는다 — describeDatabase 는 호스트·DB 이름만 보여 준다.
//
// Neon 주소 모양: postgresql://<user>:<pw>@ep-<id>[-pooler].<region>.aws.neon.tech/<db>?sslmode=require
// - 같은 브랜치(compute endpoint)의 pooled·direct 주소는 호스트 첫 칸의 "-pooler" 만 다르다.
// - 다른 브랜치는 ep-<id> 가 다르다. 그래서 "-pooler" 를 뗀 호스트 + 포트 + DB 이름이 같으면 같은 DB 로 본다.

/** Neon 은 쉬다가(scale to zero) 첫 연결 때 깨어나느라 몇 초 걸릴 수 있다 — Prisma 기본값(5초·10초)보다 넉넉히 */
export const CONNECT_TIMEOUT_SECONDS = 30;
export const POOL_TIMEOUT_SECONDS = 30;

/** connect_timeout·pool_timeout 이 없으면 넉넉한 값으로 붙인다. 이미 있으면 그대로 둔다 */
export function withTimeouts(url: string): string {
  const u = new URL(url);
  if (!u.searchParams.has("connect_timeout")) u.searchParams.set("connect_timeout", String(CONNECT_TIMEOUT_SECONDS));
  if (!u.searchParams.has("pool_timeout")) u.searchParams.set("pool_timeout", String(POOL_TIMEOUT_SECONDS));
  return u.toString();
}

export interface DatabaseIdentity {
  /** 소문자, Neon "-pooler" 를 뗀 호스트 */
  host: string;
  port: string;
  database: string;
  /** Neon 이 options=endpoint=<id> 로 브랜치를 지정할 때 그 값 (없으면 "") */
  endpoint: string;
}

export function databaseIdentity(url: string): DatabaseIdentity {
  const u = new URL(url);
  const [first, ...rest] = u.hostname.toLowerCase().split(".");
  const host = [first.replace(/-pooler$/, ""), ...rest].join(".");
  const endpoint = /endpoint=([^\s&]+)/.exec(u.searchParams.get("options") ?? "")?.[1]?.replace(/-pooler$/, "") ?? "";
  return {
    host,
    port: u.port || "5432",
    database: decodeURIComponent(u.pathname.replace(/^\//, "")) || "postgres",
    endpoint,
  };
}

/** 같은 DB(호스트·포트·DB 이름·브랜치)를 가리키는지. pooled·direct 차이와 사용자·비밀번호·기타 옵션은 무시한다 */
export function sameDatabase(a: string, b: string): boolean {
  const x = databaseIdentity(a);
  const y = databaseIdentity(b);
  return x.host === y.host && x.port === y.port && x.database === y.database && x.endpoint === y.endpoint;
}

/** 로그용: 비밀번호 없이 "호스트/DB" 만 */
export function describeDatabase(url: string): string {
  const { host, database } = databaseIdentity(url);
  return `${host}/${database}`;
}

/**
 * Prisma 테스트가 테이블을 비우기 전에 부른다. TEST_DATABASE_URL 이 개발 DB(DATABASE_URL·DIRECT_URL)와 같으면 던진다.
 * 개발 데이터를 지우지 않게 하는 안전장치 (M0-2).
 */
export function assertSafeTestDatabase(testUrl: string, devUrls: Record<string, string | undefined>): void {
  for (const [name, devUrl] of Object.entries(devUrls)) {
    if (devUrl && sameDatabase(testUrl, devUrl)) {
      throw new Error(
        `TEST_DATABASE_URL 이 ${name} 와 같은 DB(${describeDatabase(testUrl)})를 가리킵니다. ` +
          "테스트는 테이블을 비우므로 개발 데이터가 지워집니다 — Neon test 브랜치처럼 다른 DB 주소를 넣으세요.",
      );
    }
  }
}
