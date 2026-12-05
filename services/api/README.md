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

`DATABASE_URL`이 없으면 전부 메모리에 저장하고(서버를 다시 켜면 비워진다) 카탈로그는 fixture 에서 읽는다. 있으면 사용자·방·배치안·초대를 PostgreSQL에 저장하고 카탈로그도 `catalog_items` 테이블에서 읽는다 — 시작 로그가 `저장소: postgres`.

**Neon (기본)** — 콘솔 → 프로젝트 → Connect 에서 주소를 복사해 `.env`에 넣는다.

| 변수 | 넣을 값 | 쓰는 곳 |
| --- | --- | --- |
| `DATABASE_URL` | 개발 브랜치 **pooled** 주소 (호스트에 `-pooler`) | 앱 (`npm run dev`) |
| `DIRECT_URL` | 같은 개발 브랜치 **direct** 주소 (`-pooler` 없음) | 마이그레이션 (`npm run db:deploy`·`db:migrate`) — `schema.prisma`의 `directUrl` |
| `TEST_DATABASE_URL` | 개발과 **다른 test 브랜치**의 direct 주소 (Branches → Create branch 후 그 브랜치의 Connect) | `npm test`의 Prisma 테스트만 |

```bash
npm run db:deploy      # prisma migrate deploy — prisma/migrations 를 DIRECT_URL 에 적용 (처음 한 번, 마이그레이션이 늘 때마다)
npm run db:status      # 적용 안 된 마이그레이션 확인
npm run db:seed        # 카탈로그 fixture → catalog_items (처음 한 번, catalog*.json 이 바뀔 때마다)
npm run dev            # "[api] listening on :4000 (저장소: postgres, ...)"
```

**카탈로그 시드 (M3-1)** — DB 모드의 `GET /catalog`·`GET /catalog/:itemId`·추천 프록시(엔진에 넘기는 카탈로그)·포스트잇 미리보기는 `catalog_items`에서 읽는다. 서버는 이 테이블을 채우지 않으므로 마이그레이션 뒤에 `npm run db:seed`를 한 번 돌린다. 비어 있으면 서버는 뜨지만 `catalog_items 가 비어 있습니다 … npm run db:seed 를 먼저 실행하세요` 경고를 찍고 목록이 빈다.

- 읽는 파일: `packages/schema/fixtures/catalog*.json` 중 `*.sample.json`을 뺀 것, 파일 이름순 (지금은 `catalog.json` 25개). fixture 모드도 같은 파일을 읽는다.
- 먼저 항목마다 MarketFurnitureItem 스키마로 검증한다. 하나라도 틀리거나 itemId 가 겹치면 `catalog.json 4번째 항목 [3] cat_... /price/amount ...`처럼 파일·몇 번째를 찍고 exit 1 — DB 는 건드리지 않는다.
- 통과하면 트랜잭션 하나로 `catalog_items`를 파일과 똑같이 맞춘다: itemId 로 upsert(값이 바뀌었으면 덮어씀) + 파일에 없는 itemId 는 삭제. 몇 번을 돌려도 결과가 같다 (`upsert 25개, 삭제 0개 → 현재 25개`).
- 품절은 파일에서 지우지 말고 `"status": "unavailable"`로 바꾼다 — 목록에서는 빠지고 단건 조회는 계속 200 (저장된 배치안이 보이도록). 파일에서 지운 상품은 fixture 모드와 똑같이 404.
- 테이블: `item_id`(PK)·`category`·`width`·`depth`·`height`(mm)·`price`(KRW)·`status`는 필터용 컬럼, `sort_order`는 fixture 순서(목록 순서를 fixture 모드와 맞춤), `data`(JSONB)에 MarketFurnitureItem 전체. 응답은 `data`를 그대로 돌려준다.
- 대상 DB 는 `.env`의 `DATABASE_URL`. 주소는 출력하지 않는다. Docker 로컬 DB·Neon dev 브랜치 모두 같은 명령.

- Neon은 쉬다가(scale to zero) 첫 연결 때 깨어나느라 몇 초 걸릴 수 있다. 주소에 `connect_timeout`·`pool_timeout`이 없으면 앱·마이그레이션 모두 30초로 붙인다 (`src/dbUrl.ts`, `scripts/prisma.mjs`).
- `db:*` 스크립트는 `scripts/prisma.mjs`를 거친다 — `.env`를 읽고, `DIRECT_URL`이 비어 있으면 `DATABASE_URL`을 쓴다.

**로컬 Docker (다른 팀원)** — `DIRECT_URL`은 비워 둔다.

```bash
npm run db:up          # docker compose 로 postgres:16 (:5432, 볼륨 pgdata)
# .env 에 DATABASE_URL=postgresql://zipchak:zipchak@localhost:5432/zipchak
npm run db:migrate     # prisma migrate dev (prisma generate 는 npm install 의 postinstall)
```

**테스트** — rooms·layouts·invites·postits·추천(저장된 방)·저장소·이벤트(퍼널 SQL 포함) 테스트는 `[memory]`와 `[postgres]` 두 번, 카탈로그 테스트는 `[fixture]`와 `[postgres]`(catalog_items 를 비우고 시드한 뒤 조회, `npm run db:seed` 두 번 실행) 두 번 돈다. `[postgres]`는 `TEST_DATABASE_URL`이 있을 때만(없으면 skip — CI). 시작할 때 그 DB에 `migrate deploy`를 하고 파일마다 테이블을 비우므로(그때는 파일을 하나씩 돌린다), `TEST_DATABASE_URL`이 `DATABASE_URL`·`DIRECT_URL`과 같은 DB(호스트·포트·DB 이름·브랜치, pooled/direct 차이는 무시)면 **아무것도 지우지 않고 바로 실패**한다.

| 환경변수 | 기본값 | 설명 |
| --- | --- | --- |
| `DATABASE_URL` | (없음 → 메모리·fixture) | 있으면 Prisma(PostgreSQL): `users`·`rooms`·`layouts`·`invites`·`catalog_items`(채우기는 `npm run db:seed`)·`events` |
| `DIRECT_URL` | `DATABASE_URL` | 마이그레이션용 direct 주소 (Neon) |
| `TEST_DATABASE_URL` | (없음 → Prisma 테스트 skip) | Prisma 테스트 전용 DB. 개발 DB와 같으면 테스트 실패 |
| `JWT_SECRET` | 개발: 경고 + 개발용 값 | HS256 서명 비밀. `NODE_ENV=production`인데 없으면 서버가 뜨지 않는다 |
| `JWT_EXPIRES_IN` | `7d` | JWT 유효 기간 |
| `ALLOW_DEMO_AUTH` | production `false`, 그 밖 `true` | JWT 가 아닌 Bearer(`demo` 등)를 예전 임시 규칙으로 받아 줄지 |
| `ADMIN_EMAILS` | (없음 → 아무도 못 봄) | `GET /admin/funnel`을 볼 수 있는 이메일, 쉼표 구분·대소문자 무시 (M0-3) |

### 프로덕션 배포 (Render + Neon)

이미지는 `services/api/Dockerfile` (멀티스테이지: 빌드 → 실행, `NODE_ENV=production`, `prisma generate` 포함). **빌드 컨텍스트는 저장소 루트**다 — 서버가 `packages/schema`(스키마·템플릿·카탈로그)를 읽기 때문.
컨테이너가 시작하면 `scripts/start.mjs`가 `DATABASE_URL`이 있을 때 `prisma migrate deploy`(DIRECT_URL 사용)를 하고 서버를 띄운다. 마이그레이션이 실패하면 서버를 띄우지 않는다. **시드는 자동으로 돌리지 않는다.**

```bash
# 로컬 확인 (저장소 루트에서)
docker build -f services/api/Dockerfile -t zipchak-api .
docker run --rm -p 4000:4000 -e JWT_SECRET=<임의 값> zipchak-api                  # DB 없이 (메모리)
cd services/api && npm run db:up && cd ../..                                          # 로컬 Postgres (docker-compose)
docker run --rm -p 4000:4000 -e JWT_SECRET=<임의 값> \
  -e DATABASE_URL=postgresql://zipchak:zipchak@host.docker.internal:5432/zipchak zipchak-api
curl localhost:4000/health && curl localhost:4000/templates
```

Render 웹 서비스 설정: Runtime **Docker**, Root Directory 비움(저장소 루트), Dockerfile Path `services/api/Dockerfile`, Health Check Path `/health`, Branch `dev`(12/11 코드 동결 뒤 `main`으로 바꾼다).
환경변수는 `.env.example`의 `[PROD]` 항목을 Render 대시보드 Environment 에만 넣는다 (`PORT`는 Render 가 넣는다).

**카탈로그 시드 (배포 후 한 번, 카탈로그 fixture 가 바뀔 때마다):** Render 무료 플랜은 셸이 없으니 내 PC에서 프로덕션 DB 로 돌린다. 주소는 셸 환경변수로만 주고 파일·커밋에 남기지 않는다.

```bash
cd services/api
DATABASE_URL='<Neon production pooled 주소>' npm run db:seed
# 또는 이미지로: docker run --rm -e DATABASE_URL='<주소>' zipchak-api node dist/seed.js
```

`GET /health`는 프로세스가 떠 있는지만 본다 (`{ ok: true }`, **DB 연결은 확인하지 않는다**). DB 연결은 서버가 시작할 때 확인하고, 실패하면 서버가 뜨지 않는다 (`src/db.ts`). Neon 이 쉬는 중이어도 헬스체크가 실패하지 않게 일부러 얕게 둔다.

### 퍼널 이벤트 (M0-3)

`events` 테이블 하나(`DATABASE_URL` 없으면 메모리): `id`(`evt_`+ULID) · `type` · `room_id` · `layout_id` · `item_id` · `actor_id` · `meta`(JSONB) · `created_at`. 이름은 `docs/openapi.yaml` `POST /events`의 type enum 이 기준이다.

| 누가 남기나 | 이벤트 |
| --- | --- |
| 웹 → `POST /events` (`apps/web/src/market/MarketPanel.tsx`) | `item_previewed`, `purchase_click` |
| API 가 성공 응답 직후 스스로 | `room_created`(POST /rooms) · `questions_answered`·`recommend_viewed`(추천 성공) · `layout_saved`(POST /rooms/:roomId/layouts, PUT /layouts/:id — `meta.action` create/update) · `invite_created` · `invite_opened`(GET /invites/:token, QR 이미지는 제외) · `postit_added`(POST /layouts/:id/postits, /internal/postits — `meta.via` api/realtime) |

- `POST /events`는 본문을 openapi 스키마로 검증(틀리면 400)하고 202. Bearer·X-Invite-Token·익명 모두 받는다. `actor_id` = 검증된 사용자 `user_...` / 살아 있는 초대 토큰의 `guest_<sha256 앞 26자>`(포스트잇 author 와 같은 값) / `null`. 토큰이 틀리거나 만료돼도 막지 않고 익명으로 남긴다.
- API 가 스스로 남기는 이벤트는 응답을 보낸 뒤 기다리지 않고 기록한다 — 기록이 실패해도 본 요청은 성공이고 `[api] 이벤트 … 기록 실패 (본 요청은 성공)` 경고만 남는다. 실패한 요청(4xx·5xx)은 남기지 않는다.
- `GET /admin/funnel?from=&to=` — `POST /auth/login`으로 받은 JWT 의 사용자 이메일이 `ADMIN_EMAILS`에 있을 때만 200. 일반 사용자·데모 Bearer 403, 토큰 없음 401. `from`·`to`는 `YYYY-MM-DD`(UTC, `to`는 그날까지 포함) 또는 Z·오프셋이 붙은 ISO 시각(`to`는 제외). 응답:

```json
{ "from": "2026-12-01T00:00:00.000Z", "to": "2026-12-08T00:00:00.000Z",
  "steps": [ { "step": 1, "type": "room_created", "rooms": 40, "roomsWithEvent": 40, "conversion": null },
             { "step": 2, "type": "recommend_viewed", "rooms": 30, "roomsWithEvent": 52, "conversion": 0.75 }, "… 7단계" ] }
```

  단계: `room_created → recommend_viewed → layout_saved → purchase_click → invite_created → invite_opened → postit_added`. `rooms` = 기간 안에 그 단계와 **앞 단계를 모두** 가진 방(roomId) 수, `conversion` = `rooms` / 앞 단계 `rooms`(소수 4자리, 1단계·앞 단계 0이면 null), `roomsWithEvent` = 앞 단계와 상관없이 그 이벤트가 있는 방 수. 템플릿 방처럼 `room_created`가 없는 방은 `rooms`에서 빠지고 `roomsWithEvent`에만 잡힌다.

**퍼널 SQL** — Prisma 모드의 `/admin/funnel`이 그대로 실행하는 문장 (`src/events.prisma.ts` `FUNNEL_SQL`, 테스트가 이 README 와 같은지 확인한다). `$1` = from(포함), `$2` = to(제외), ISO 문자열 또는 NULL. psql 에서는 `$1`·`$2`를 `NULL` 이나 `'2026-12-01'`로 바꿔 돌린다.

```sql
WITH scoped AS (
  SELECT room_id, type
  FROM events
  WHERE room_id IS NOT NULL
    AND ($1::text IS NULL OR created_at >= ($1::timestamptz AT TIME ZONE 'UTC'))
    AND ($2::text IS NULL OR created_at <  ($2::timestamptz AT TIME ZONE 'UTC'))
),
per_room AS (
  SELECT room_id,
         bool_or(type = 'room_created')     AS s1,
         bool_or(type = 'recommend_viewed') AS s2,
         bool_or(type = 'layout_saved')     AS s3,
         bool_or(type = 'purchase_click')   AS s4,
         bool_or(type = 'invite_created')   AS s5,
         bool_or(type = 'invite_opened')    AS s6,
         bool_or(type = 'postit_added')     AS s7
  FROM scoped
  GROUP BY room_id
),
funnel AS (
            SELECT 1 AS step, 'room_created'     AS type, count(*) FILTER (WHERE s1)                                    AS rooms, count(*) FILTER (WHERE s1) AS rooms_with_event FROM per_room
  UNION ALL SELECT 2,         'recommend_viewed',         count(*) FILTER (WHERE s1 AND s2),                                      count(*) FILTER (WHERE s2) FROM per_room
  UNION ALL SELECT 3,         'layout_saved',             count(*) FILTER (WHERE s1 AND s2 AND s3),                               count(*) FILTER (WHERE s3) FROM per_room
  UNION ALL SELECT 4,         'purchase_click',           count(*) FILTER (WHERE s1 AND s2 AND s3 AND s4),                        count(*) FILTER (WHERE s4) FROM per_room
  UNION ALL SELECT 5,         'invite_created',           count(*) FILTER (WHERE s1 AND s2 AND s3 AND s4 AND s5),                 count(*) FILTER (WHERE s5) FROM per_room
  UNION ALL SELECT 6,         'invite_opened',            count(*) FILTER (WHERE s1 AND s2 AND s3 AND s4 AND s5 AND s6),          count(*) FILTER (WHERE s6) FROM per_room
  UNION ALL SELECT 7,         'postit_added',             count(*) FILTER (WHERE s1 AND s2 AND s3 AND s4 AND s5 AND s6 AND s7),   count(*) FILTER (WHERE s7) FROM per_room
)
SELECT step,
       type,
       rooms::int            AS rooms,
       rooms_with_event::int AS rooms_with_event,
       CASE WHEN step = 1 THEN NULL
            ELSE round(rooms::numeric / NULLIF(lag(rooms) OVER (ORDER BY step), 0), 4)::float8
       END AS conversion
FROM funnel
ORDER BY step
```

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
curl -X POST localhost:4000/layouts/<layoutId>/validate \
  -H "content-type: application/json" -d @layout.json            # M4-2 배치 검사 → { violations, analysis } (저장 안 함. 저장된 방이면 Bearer)
curl -X POST localhost:4000/auth/login -H "content-type: application/json" \
  -d '{"email":"me@example.ac.kr","password":"password1234"}'   # M0-1 로그인 (처음 보는 이메일이면 가입) → { accessToken, user }
curl -X POST localhost:4000/rooms -H "authorization: Bearer demo" \
  -H "content-type: application/json" -d @room-create.json      # M0-2 방 저장 (roomId·ownerId·시간은 서버가 채움)
curl localhost:4000/rooms -H "authorization: Bearer demo"       # M0-2 내 방 목록
curl -X POST localhost:4000/rooms/<roomId>/invites -H "authorization: Bearer demo"   -H "content-type: application/json" -d '{"permission":"postit"}'   # M5-1 초대 링크·QR (기본 7일, expiresIn 초 ≥ 60)
curl localhost:4000/invites/<inviteToken>                       # M5-1 게스트 입장 (인증 없음) → roomId·layoutId·permission·guestId
curl -X POST localhost:4000/events -H "content-type: application/json" \n  -d '{"type":"purchase_click","roomId":"<roomId>","itemId":"cat_desk_micke_730"}'   # M0-3 퍼널 이벤트 → 202
curl "localhost:4000/admin/funnel?from=2026-12-01&to=2026-12-07" -H "authorization: Bearer <관리자 accessToken>"   # M0-3 단계별 전환율 (ADMIN_EMAILS)
curl localhost:4000/rooms/<roomId> -H "x-invite-token: <inviteToken>"   # 게스트는 초대의 방·배치안만 읽기
```

- 템플릿은 시작할 때 `packages/schema/fixtures/`에서 읽어 스키마로 검증한다. 틀린 파일이 있으면 서버가 뜨지 않는다. 카탈로그는 `DATABASE_URL`이 없으면 같은 방식(`catalog*.json`, `*.sample.json` 제외)으로, 있으면 `catalog_items`에서 읽는다 (위 "카탈로그 시드"). 규칙은 두 모드가 같다: 목록은 `status=available`만 + 필터(이하), fixture 순서 / 단건은 `unavailable`도 200, 없으면 404.
- 엔진 프록시(`/questions`, `/rooms/:roomId/recommend`)는 `ENGINE_URL`의 엔진을 부른다. 엔진이 꺼져 있거나 10초 안에 답이 없으면 502 `ENGINE_UNAVAILABLE`. 방은 템플릿을 먼저 찾고(인증 없음), 아니면 저장된 방 중 Bearer 사용자의 방만 쓴다 — 남의 방·없는 방·토큰 없음은 404, 토큰이 틀리면 401. 결과는 저장하지 않는다.
- 배치 검사(M4-2) `POST /layouts/:layoutId/validate`: 본문 `FurnitureLayout`을 ajv로 검증하고(경로·본문 `layoutId`가 다르면 400) 엔진 `/v1/layouts:validate`에 `{ room, layout, catalog }`(catalog = 배치안이 쓰는 상품만)를 넘겨 `{ violations, analysis }`를 돌려준다. **아무것도 저장하지 않고** 저장된 배치안도 읽지 않는다 — 추천으로 받아 아직 저장 안 한 배치안도 검사할 수 있다. 방은 본문 `roomId`로 추천과 같은 규칙(위)으로 찾는다. 엔진 다운·응답이 ValidateResult 모양이 아니면 502 `ENGINE_UNAVAILABLE`. 포스트잇 제안 미리보기와 같은 함수(`src/layoutCheck.ts`)를 쓴다.
- 방·배치안(`/rooms`, `/rooms/:roomId/layouts`, `/layouts/:layoutId`)은 `DATABASE_URL`이 있으면 **PostgreSQL**(`rooms`·`layouts`의 `data` JSONB에 RoomData·FurnitureLayout 통째, 조회용 id·ownerId·version·시간만 컬럼), 없으면 메모리에 저장한다. PUT은 `WHERE version = <보낸 version>` 조건부 UPDATE 한 문장이라 동시에 두 요청이 와도 하나만 성공하고 나머지는 409. 사용자는 `Authorization: Bearer <accessToken>`으로 정한다(아래 로그인). 남의 방은 404, 남의 배치안 PUT 은 403, version 이 다르면 409.
- 로그인(M0-1) `POST /auth/login` = 이메일+비밀번호만 (카카오 본문은 400). 처음 보는 이메일이면 그 자리에서 가입(bcrypt 해시, `userId` = `user_`+ULID, `displayName` = 이메일 @ 앞)하고 로그인한다. 이메일은 소문자로 맞춘다. 비밀번호 틀림 401 `INVALID_CREDENTIALS`, 이메일 형식·8자 미만 400. `accessToken` = HS256 JWT (`sub`=userId, `name`=displayName, 유효 `JWT_EXPIRES_IN`).
- `requireUser`: JWT 검증 성공 → 그 사용자. 실패(변조·만료·JWT 아님)하면 `ALLOW_DEMO_AUTH=true`일 때만 예전 임시 규칙(`demo` → `user_demo`, `user_...` 그대로, 긴 값은 해시)으로 받아 주고 `false`면 401. 웹·iOS의 `Bearer demo`는 개발 기본값(true)에서 그대로 붙는다.
- 초대(`/rooms/:roomId/invites`, `/invites/:inviteToken`, `/invites/:inviteToken/qr.png`)도 같은 저장소(`invites` 테이블 / 메모리)에 둔다. 방 주인만 만들 수 있고(남의 방·배치안 없는 방은 404), `layoutId`는 만들 때 방의 최신 배치안으로 고정된다. `url` = `PUBLIC_WEB_URL` + `/v/<inviteToken>`, `qrPngUrl` = `PUBLIC_API_URL`(없으면 요청 Host) + `/invites/<inviteToken>/qr.png` (API가 PNG를 만든다). 없는 초대 404, 만료 410 `EXPIRED_INVITE`.
- 포스트잇(M5-2)은 배치안의 `postits[]` 안에 저장한다 (Postgres에서는 jsonb 배열 이어 붙이기 한 문장 — 동시에 붙여도 사라지지 않는다). `POST /layouts/:layoutId/postits` = 주인(Bearer) 또는 `permission=postit` 게스트(`X-Invite-Token`, author id 는 초대 토큰마다 고정 `guest_<sha256 앞 26자>`, 이름 "손님"). 붙여도 `version` 은 그대로고 `updatedAt` 만 바뀐다(PUT 과 서로 덮어쓰지 않음). `POST .../postits/:postitId/preview` = 주인만, 엔진 `/v1/layouts:validate` 로 검사하고 저장하지 않는다(엔진 다운 502). `POST /internal/postits` = 실시간 서버(C) 전용, `X-Internal-Token` 이 `REALTIME_INTERNAL_TOKEN` 과 같아야 한다(비어 있으면 항상 401).
- 게스트는 `X-Invite-Token: <inviteToken>`으로 `GET /rooms/:roomId`, `GET /layouts/:layoutId`만 쓸 수 있다 — 그 초대의 방·배치안이 아니면 404, 만료 410, 없는 토큰 401. 그 밖의 경로(쓰기 전부, 목록)에 초대 토큰만 오면 403. `Authorization`이 같이 오면 Bearer로 판단한다.
- 에러는 항상 `{ "error": { "code", "message", "details" } }`. 스키마 검증 실패는 400 `VALIDATION_FAILED`, `details.errors[]`에 `{ path, message }`.

구조: `src/app.ts`(createApp — 라우트 조립) · `src/index.ts`(listen) · `src/config.ts` · `src/errors.ts` · `src/schema.ts`(ajv) · `src/store.ts`·`src/store.prisma.ts`(방·배치안·초대 저장소) · `src/catalog.ts`·`src/catalog.prisma.ts`(카탈로그 파일 읽기·저장소·시드) · `src/seed.ts`(`npm run db:seed`) · `src/dbUrl.ts`(DB 주소·타임아웃·테스트 DB 안전장치) · `scripts/prisma.mjs`(Prisma CLI 감싸기) · `src/auth.ts`(JWT·데모 Bearer) · `src/users.ts`·`src/users.prisma.ts`(사용자 저장소) · `src/events.ts`·`src/events.prisma.ts`(퍼널 이벤트 저장소·퍼널 SQL) · `src/db.ts`(메모리/Prisma 고르기, 빈 카탈로그 경고) · `prisma/`(스키마·마이그레이션) · `src/guest.ts`(X-Invite-Token) · `src/routes/*`.
규칙과 담당 기능은 `CLAUDE.md`, 계약은 `docs/openapi.yaml`(요약 `docs/api.md`).
