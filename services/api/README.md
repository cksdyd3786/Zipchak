# services/api — REST API (담당 E)

```bash
npm install
cp .env.example .env   # 선택. 없으면 기본값 (PORT 4000, CORS_ORIGIN http://localhost:5173, ENGINE_URL http://localhost:8000, PUBLIC_WEB_URL http://localhost:5173)
npm run dev            # 실제 서버 (:4000)
npm test               # vitest
npm run build          # tsc → dist/ (npm start 로 실행)
npm run mock           # docs/openapi.yaml 기반 Mock 서버 (:4000) — 아직 구현 안 된 경로용
```

### DB 설정 (선택, M0-1·M0-2)

`DATABASE_URL`이 없으면 전부 메모리에 저장한다 (서버를 다시 켜면 비워진다). 있으면 사용자·방·배치안·초대를 PostgreSQL에 저장한다 — 시작 로그가 `저장소: postgres`.

**Neon (기본)** — 콘솔 → 프로젝트 → Connect 에서 주소를 복사해 `.env`에 넣는다.

| 변수 | 넣을 값 | 쓰는 곳 |
| --- | --- | --- |
| `DATABASE_URL` | 개발 브랜치 **pooled** 주소 (호스트에 `-pooler`) | 앱 (`npm run dev`) |
| `DIRECT_URL` | 같은 개발 브랜치 **direct** 주소 (`-pooler` 없음) | 마이그레이션 (`npm run db:deploy`·`db:migrate`) — `schema.prisma`의 `directUrl` |
| `TEST_DATABASE_URL` | 개발과 **다른 test 브랜치**의 direct 주소 (Branches → Create branch 후 그 브랜치의 Connect) | `npm test`의 Prisma 테스트만 |

```bash
npm run db:deploy      # prisma migrate deploy — prisma/migrations 를 DIRECT_URL 에 적용 (처음 한 번, 마이그레이션이 늘 때마다)
npm run db:status      # 적용 안 된 마이그레이션 확인
npm run dev            # "[api] listening on :4000 (저장소: postgres, ...)"
```

- Neon은 쉬다가(scale to zero) 첫 연결 때 깨어나느라 몇 초 걸릴 수 있다. 주소에 `connect_timeout`·`pool_timeout`이 없으면 앱·마이그레이션 모두 30초로 붙인다 (`src/dbUrl.ts`, `scripts/prisma.mjs`).
- `db:*` 스크립트는 `scripts/prisma.mjs`를 거친다 — `.env`를 읽고, `DIRECT_URL`이 비어 있으면 `DATABASE_URL`을 쓴다.

**로컬 Docker (다른 팀원)** — `DIRECT_URL`은 비워 둔다.

```bash
npm run db:up          # docker compose 로 postgres:16 (:5432, 볼륨 pgdata)
# .env 에 DATABASE_URL=postgresql://zipchak:zipchak@localhost:5432/zipchak
npm run db:migrate     # prisma migrate dev (prisma generate 는 npm install 의 postinstall)
```

**테스트** — rooms·layouts·invites·postits·추천(저장된 방)·저장소 테스트는 `[memory]`와 `[postgres]` 두 번 돈다. `[postgres]`는 `TEST_DATABASE_URL`이 있을 때만(없으면 skip — CI). 시작할 때 그 DB에 `migrate deploy`를 하고 파일마다 테이블을 비우므로(그때는 파일을 하나씩 돌린다), `TEST_DATABASE_URL`이 `DATABASE_URL`·`DIRECT_URL`과 같은 DB(호스트·포트·DB 이름·브랜치, pooled/direct 차이는 무시)면 **아무것도 지우지 않고 바로 실패**한다.

| 환경변수 | 기본값 | 설명 |
| --- | --- | --- |
| `DATABASE_URL` | (없음 → 메모리) | 있으면 Prisma(PostgreSQL): `users`·`rooms`·`layouts`·`invites` |
| `DIRECT_URL` | `DATABASE_URL` | 마이그레이션용 direct 주소 (Neon) |
| `TEST_DATABASE_URL` | (없음 → Prisma 테스트 skip) | Prisma 테스트 전용 DB. 개발 DB와 같으면 테스트 실패 |
| `JWT_SECRET` | 개발: 경고 + 개발용 값 | HS256 서명 비밀. `NODE_ENV=production`인데 없으면 서버가 뜨지 않는다 |
| `JWT_EXPIRES_IN` | `7d` | JWT 유효 기간 |
| `ALLOW_DEMO_AUTH` | production `false`, 그 밖 `true` | JWT 가 아닌 Bearer(`demo` 등)를 예전 임시 규칙으로 받아 줄지 |

```bash
curl localhost:4000/health
curl localhost:4000/templates                              # M1-3 원룸 템플릿 3종
curl "localhost:4000/catalog?category=desk&maxWidth=1200"  # M3-1 카탈로그 (category·maxWidth·maxDepth·maxPrice)
curl localhost:4000/catalog/cat_desk_micke_730             # 상품 하나 (품절이어도 200, 없으면 404)
curl localhost:4000/questions                               # M2-1 취향 질문 (엔진 프록시, 엔진이 :8000 에 떠 있어야 함)
curl -X POST localhost:4000/rooms/room_01J0TEMPLATE04PYSTUDIO00/recommend \
  -H "content-type: application/json" -d '{"answers":{"deskHours":"gt4"}}'   # M2-1 배치안 3개 (템플릿 방은 인증 없이)
curl -X POST localhost:4000/rooms/<내 roomId>/recommend -H "authorization: Bearer <accessToken>" \
  -H "content-type: application/json" -d '{"answers":{}}'               # 저장된 내 방으로 추천 (M0-2)
curl -X POST localhost:4000/auth/login -H "content-type: application/json" \
  -d '{"email":"me@example.ac.kr","password":"password1234"}'   # M0-1 로그인 (처음 보는 이메일이면 가입) → { accessToken, user }
curl -X POST localhost:4000/rooms -H "authorization: Bearer demo" \
  -H "content-type: application/json" -d @room-create.json      # M0-2 방 저장 (roomId·ownerId·시간은 서버가 채움)
curl localhost:4000/rooms -H "authorization: Bearer demo"       # M0-2 내 방 목록
curl -X POST localhost:4000/rooms/<roomId>/invites -H "authorization: Bearer demo"   -H "content-type: application/json" -d '{"permission":"postit"}'   # M5-1 초대 링크·QR (기본 7일, expiresIn 초 ≥ 60)
curl localhost:4000/invites/<inviteToken>                       # M5-1 게스트 입장 (인증 없음) → roomId·layoutId·permission·guestId
curl localhost:4000/rooms/<roomId> -H "x-invite-token: <inviteToken>"   # 게스트는 초대의 방·배치안만 읽기
```

- 템플릿·카탈로그는 시작할 때 `packages/schema/fixtures/`에서 읽어 스키마로 검증한다. 틀린 파일이 있으면 서버가 뜨지 않는다. (DB 적재는 #14 후속)
- 엔진 프록시(`/questions`, `/rooms/:roomId/recommend`)는 `ENGINE_URL`의 엔진을 부른다. 엔진이 꺼져 있거나 10초 안에 답이 없으면 502 `ENGINE_UNAVAILABLE`. 방은 템플릿을 먼저 찾고(인증 없음), 아니면 저장된 방 중 Bearer 사용자의 방만 쓴다 — 남의 방·없는 방·토큰 없음은 404, 토큰이 틀리면 401. 결과는 저장하지 않는다.
- 방·배치안(`/rooms`, `/rooms/:roomId/layouts`, `/layouts/:layoutId`)은 `DATABASE_URL`이 있으면 **PostgreSQL**(`rooms`·`layouts`의 `data` JSONB에 RoomData·FurnitureLayout 통째, 조회용 id·ownerId·version·시간만 컬럼), 없으면 메모리에 저장한다. PUT은 `WHERE version = <보낸 version>` 조건부 UPDATE 한 문장이라 동시에 두 요청이 와도 하나만 성공하고 나머지는 409. 사용자는 `Authorization: Bearer <accessToken>`으로 정한다(아래 로그인). 남의 방은 404, 남의 배치안 PUT 은 403, version 이 다르면 409.
- 로그인(M0-1) `POST /auth/login` = 이메일+비밀번호만 (카카오 본문은 400). 처음 보는 이메일이면 그 자리에서 가입(bcrypt 해시, `userId` = `user_`+ULID, `displayName` = 이메일 @ 앞)하고 로그인한다. 이메일은 소문자로 맞춘다. 비밀번호 틀림 401 `INVALID_CREDENTIALS`, 이메일 형식·8자 미만 400. `accessToken` = HS256 JWT (`sub`=userId, `name`=displayName, 유효 `JWT_EXPIRES_IN`).
- `requireUser`: JWT 검증 성공 → 그 사용자. 실패(변조·만료·JWT 아님)하면 `ALLOW_DEMO_AUTH=true`일 때만 예전 임시 규칙(`demo` → `user_demo`, `user_...` 그대로, 긴 값은 해시)으로 받아 주고 `false`면 401. 웹·iOS의 `Bearer demo`는 개발 기본값(true)에서 그대로 붙는다.
- 초대(`/rooms/:roomId/invites`, `/invites/:inviteToken`, `/invites/:inviteToken/qr.png`)도 같은 저장소(`invites` 테이블 / 메모리)에 둔다. 방 주인만 만들 수 있고(남의 방·배치안 없는 방은 404), `layoutId`는 만들 때 방의 최신 배치안으로 고정된다. `url` = `PUBLIC_WEB_URL` + `/v/<inviteToken>`, `qrPngUrl` = `PUBLIC_API_URL`(없으면 요청 Host) + `/invites/<inviteToken>/qr.png` (API가 PNG를 만든다). 없는 초대 404, 만료 410 `EXPIRED_INVITE`.
- 포스트잇(M5-2)은 배치안의 `postits[]` 안에 저장한다 (Postgres에서는 jsonb 배열 이어 붙이기 한 문장 — 동시에 붙여도 사라지지 않는다). `POST /layouts/:layoutId/postits` = 주인(Bearer) 또는 `permission=postit` 게스트(`X-Invite-Token`, author id 는 초대 토큰마다 고정 `guest_<sha256 앞 26자>`, 이름 "손님"). 붙여도 `version` 은 그대로고 `updatedAt` 만 바뀐다(PUT 과 서로 덮어쓰지 않음). `POST .../postits/:postitId/preview` = 주인만, 엔진 `/v1/layouts:validate` 로 검사하고 저장하지 않는다(엔진 다운 502). `POST /internal/postits` = 실시간 서버(C) 전용, `X-Internal-Token` 이 `REALTIME_INTERNAL_TOKEN` 과 같아야 한다(비어 있으면 항상 401).
- 게스트는 `X-Invite-Token: <inviteToken>`으로 `GET /rooms/:roomId`, `GET /layouts/:layoutId`만 쓸 수 있다 — 그 초대의 방·배치안이 아니면 404, 만료 410, 없는 토큰 401. 그 밖의 경로(쓰기 전부, 목록)에 초대 토큰만 오면 403. `Authorization`이 같이 오면 Bearer로 판단한다.
- 에러는 항상 `{ "error": { "code", "message", "details" } }`. 스키마 검증 실패는 400 `VALIDATION_FAILED`, `details.errors[]`에 `{ path, message }`.

구조: `src/app.ts`(createApp — 라우트 조립) · `src/index.ts`(listen) · `src/config.ts` · `src/errors.ts` · `src/schema.ts`(ajv) · `src/store.ts`·`src/store.prisma.ts`(방·배치안·초대 저장소) · `src/dbUrl.ts`(DB 주소·타임아웃·테스트 DB 안전장치) · `scripts/prisma.mjs`(Prisma CLI 감싸기) · `src/auth.ts`(JWT·데모 Bearer) · `src/users.ts`·`src/users.prisma.ts`(사용자 저장소) · `src/db.ts`(메모리/Prisma 고르기) · `prisma/`(스키마·마이그레이션) · `src/guest.ts`(X-Invite-Token) · `src/routes/*`.
규칙과 담당 기능은 `CLAUDE.md`, 계약은 `docs/openapi.yaml`(요약 `docs/api.md`).
