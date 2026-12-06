# API 계약 (1주차 금요일 동결)

본문 스키마는 `packages/schema`가 원본이고, 기계가 읽는 계약은 [`docs/openapi.yaml`](openapi.yaml)이다 (Mock 서버: `cd services/api && npm run mock`). 이 표와 openapi.yaml이 다르면 openapi.yaml이 맞다. 바꾸려면 이슈에 `api-change` 라벨을 붙이고 E와 해당 파트가 합의한다.

두 문서는 `services/api` 구현에 맞춰 둔다. **[미구현]** 표시가 있는 경로는 계획만 있고 실제 서버에서는 404다 (Mock 서버만 응답한다).

## REST (services/api, 담당 E)

인증 열: **없음** = 헤더 불필요 · **주인** = `Authorization: Bearer <JWT>` · **게스트** = `X-Invite-Token` · **선택** = 템플릿 방은 인증 없이, 저장된 방은 주인 Bearer · **내부** = `X-Internal-Token`

| 메서드 | 경로 | 기능 ID | 인증 | 요청 → 응답 |
| --- | --- | --- | --- | --- |
| GET | `/health` | — | 없음 | → `{ ok: true }` |
| POST | `/auth/login` | M0-1 | 없음 | `{ email, password(8~72자) }` → `{ accessToken, user }`. 처음 보는 이메일이면 가입 후 로그인, 비번 틀리면 401 `INVALID_CREDENTIALS`. 카카오 OAuth는 미구현(400) |
| GET | `/rooms` | M0-2 | 주인 | → 내 방 요약 목록 `{ roomId, name, source, layoutCount, updatedAt }[]` (최신순) |
| POST | `/rooms` | M0-2 | 주인 | `RoomData`(roomId·ownerId·createdAt·updatedAt 없이) → 201 `RoomData`. 윤곽이 안 닫히면 400 `ROOM_NOT_CLOSED` |
| GET | `/rooms/:roomId` | M0-2·M5-1 | 주인 또는 게스트 | → `RoomData`. 남의 방·초대와 다른 방 404, 없는 초대 토큰 401, 만료 410 |
| GET | `/rooms/:roomId/layouts` | M0-2 | 주인 | → `FurnitureLayout[]` (최신순). 게스트 403 |
| POST | `/rooms/:roomId/layouts` | M0-2 | 주인 | `LayoutCreate` → 201 `FurnitureLayout` (version = 1). 게스트 403 |
| POST | `/rooms/:roomId/scan-asset` | M1-1 | 주인 | **[미구현]** multipart(.usdz) → `{ rawAssetUrl }` |
| GET | `/templates` | M1-3 | 없음 | → `RoomData[]` (source = template, 3개) |
| GET | `/catalog?category=&maxWidth=&maxDepth=&maxPrice=` | M3-1 | 없음 | → `MarketFurnitureItem[]` (available만). 파라미터 틀리면 400 |
| GET | `/catalog/:itemId` | M3-5 | 없음 | → `MarketFurnitureItem` (unavailable도 돌려준다) |
| GET | `/questions` | M2-1 | 없음 | → 취향 질문 목록 (엔진 프록시, 엔진 다운 502) |
| POST | `/rooms/:roomId/recommend` | M2-1 | 선택 | `{ answers, weights?, budget? }` → `FurnitureLayout[]` (최대 3, **저장 안 함**). 엔진 다운 502 (기본 배치안 폴백은 미구현) |
| POST | `/layouts/:layoutId/validate` | M4-2 | 선택 | `FurnitureLayout` → `{ violations, analysis }` (저장 안 함, 경로·본문 layoutId 다르면 400, 엔진 다운 502) |
| GET | `/layouts/:layoutId` | M0-2·M5-1 | 주인 또는 게스트 | → `FurnitureLayout`. 남의 배치안·초대와 다른 배치안 404, 만료 410 |
| PUT | `/layouts/:layoutId` | M0-2·M4-2 | 주인 | `FurnitureLayout` → `FurnitureLayout` (version + 1). version 다르면 409, 남의 배치안·게스트 403. `postits`는 본문을 무시하고 서버 값 유지 |
| POST | `/rooms/:roomId/invites` | M5-1 | 주인 | `{ permission: "view" \| "postit", expiresIn?(초, 60 ~ 100년, 기본 7일) }` → 201 `{ inviteToken, url, qrPngUrl, expiresAt }`. layoutId는 방의 최신 배치안으로 고정, 배치안 없으면 404 |
| GET | `/invites/:inviteToken` | M5-1 | 없음 | 게스트 입장 → `{ roomId, layoutId, permission, guestId }` (호출할 때마다 새 guestId. 없으면 404, 만료 410) |
| GET | `/invites/:inviteToken/qr.png` | M5-1 | 없음 | → 초대 url을 담은 PNG (없으면 404, 만료 410) |
| POST | `/layouts/:layoutId/postits` | M5-2 | 주인 또는 게스트(`permission=postit`) | `PostitCreate` → 201 postit. postitId·createdAt·resolved·author는 서버가 채움, version 불변. view 초대·다른 배치안 초대·남의 배치안 403. 가구 앵커·제안인데 그 사이 version이 바뀌면 409 |
| POST | `/layouts/:layoutId/postits/:postitId/preview` | M5-2 | 주인 | → `{ previewLayout, violations, analysis }` (저장 안 함, proposal 아니면 400, 엔진 다운 502) |
| POST | `/events` | M0-3 | 선택(주인·게스트·익명) | `{ type, roomId?, layoutId?, itemId?, meta? }` → 202. 토큰이 틀려도 익명으로 기록 |
| GET | `/admin/funnel?from=&to=` | M0-3 | 주인(JWT, `ADMIN_EMAILS`) | → `{ from, to, steps: { step, type, rooms, roomsWithEvent, conversion }[] }`. 데모 Bearer·관리자 아님 403 |
| POST | `/internal/postits` | M5-2 | 내부 | `{ layoutId, postit }` → 201 postit (이 경로만 `postit.author` 필수) |
| POST | `/internal/layouts/:layoutId/postits/:postitId/resolve` | M5-2 | 내부 **+ 주인 Bearer** | 본문 없음 → postit (resolved = true, version 불변, 멱등). 남의 배치안 403 |

웹에서 바로 부르는 포스트잇 해결 경로(`POST /layouts/:layoutId/postits/:postitId/resolve`)는 없다. 해결은 실시간 서버의 `postit:resolve`로만 한다.

에러 포맷: `{ "error": { "code": "ROOM_NOT_CLOSED", "message": "바닥 윤곽이 닫히지 않았습니다", "details": {} } }` (없는 경로도 404 `NOT_FOUND` 같은 포맷)

에러 코드 (`services/api/src/errors.ts`의 `ErrorCode`): `VALIDATION_FAILED`(400, 잘못된 JSON·너무 큰 본문 포함) · `ROOM_NOT_CLOSED`(400) · `UNAUTHORIZED`(401) · `INVALID_CREDENTIALS`(401, 로그인 비번 틀림) · `FORBIDDEN`(403) · `NOT_FOUND`(404) · `VERSION_CONFLICT`(409, `details.serverVersion`) · `EXPIRED_INVITE`(410) · `ENGINE_UNAVAILABLE`(502) · `INTERNAL`(500)

인증 헤더:
- 주인 `Authorization: Bearer <JWT>` (`POST /auth/login`, HS256). 개발에서는 `ALLOW_DEMO_AUTH`(production 기본 false)로 "Bearer demo" 같은 값도 받는다.
- 게스트 `X-Invite-Token: <inviteToken>`. `GET /rooms/:roomId`, `GET /layouts/:layoutId` 읽기와 `POST /layouts/:layoutId/postits`에만 쓴다. Bearer 없이 초대 토큰만 보내면 그 밖의 주인 전용 경로는 403.
- 실시간 서버 `X-Internal-Token` = `REALTIME_INTERNAL_TOKEN`. 이 값이 비어 있으면 `/internal/*`은 항상 401.

## 엔진 (services/engine, 담당 D) — API 서버만 호출

| 메서드 | 경로 | 요청 → 응답 |
| --- | --- | --- |
| GET | `/v1/questions` | → 질문 목록 |
| POST | `/v1/layouts:recommend` | `{ room, answers, weights?, budget?, catalog }` → `{ layouts, partial }` |
| POST | `/v1/layouts:validate` | `{ room, layout, catalog? }` → `{ violations, analysis }` |
| POST | `/v1/fit:search` | `{ room, layout, slot, catalog }` → `{ recommendedItems }` |

- `/v1/layouts:validate`의 `catalog`는 `MarketFurnitureItem[]` **선택 필드**다. 엔진은 `layout.placements[].catalogItemId`(및 `room.existingFurniture[]`)를 `itemId`로 찾아 가구별 `clearance`(와 `placementRules.underWindowAllowed`)를 여기서 읽는다. `catalog`가 없거나 해당 항목이 없으면 **카테고리 기본값**(엔진 `DEFAULT_CLEARANCE`)을 쓴다.

## Socket.io (services/realtime, 담당 C) — 네임스페이스 `/room`, 룸 = `layout:<layoutId>`

C→S 이벤트는 마지막 인자로 ack 콜백(`reply`)을 받을 수 있다. 콜백이 없으면 실패를 `error` 이벤트로 보낸다.

| 방향 | 이벤트 | 페이로드 |
| --- | --- | --- |
| C→S | `room:join` | `{ layoutId, token, displayName?(40자), role?: "owner", demo? }`. `role: "owner"`면 token = JWT(API로 주인 확인), 아니면 token = inviteToken. ack → `{ layoutId, readOnly }` 또는 `{ error: "FORBIDDEN" }`. `demo: true` + token `"test"`는 `REALTIME_ALLOW_DEMO=1`일 때만 (저장 불가, 룸 `demo:<layoutId>`) |
| S→C | `room:state` | `{ layout, visitors[] }` (demo 입장이면 layout = null) |
| S→C | `room:access` | `{ readOnly }` — 주인 빼고 10명을 넘으면 읽기 전용 (주인은 항상 쓰기 가능) |
| C→S | `presence:update` | `{ position{x,y,z}, yawDeg }` (서버가 10Hz로 스로틀, 읽기 전용이면 무시) |
| S→C | `presence:broadcast` | `{ visitorId, displayName, position, yawDeg }` |
| S→C | `presence:left` | `visitorId` (소켓 id) |
| C→S | `postit:add` | postit 초안 (주인 또는 `permission=postit` 게스트) → API `POST /internal/postits` 저장 후 `postit:added` 브로드캐스트. ack → `{ postit }` 또는 `{ error }`. 앞 저장이 끝나기 전에 또 보내면 `SAVE_FAILED` |
| C→S | `postit:saved` | `postitId` — REST로 이미 저장한 포스트잇을 다른 방문자에게 `postit:added`로 알린다 (쓰기 없음) |
| S→C | `postit:added` | postit |
| C→S | `postit:resolve` | `{ postitId }` (주인만) → API `POST /internal/layouts/:layoutId/postits/:postitId/resolve`(주인 JWT 같이 전달) 후 `postit:resolved` 브로드캐스트. ack → `{ postit }` 또는 `{ error }` (내부 토큰이 없으면 `SAVE_FAILED`) |
| S→C | `postit:resolved` | postit (resolved = true) |
| S→C | `error` | `{ code: "FORBIDDEN" \| "ROOM_FULL" \| "SAVE_FAILED" \| "REST_REQUIRED", message }` (만료된 초대도 `FORBIDDEN`. `REST_REQUIRED` = `postit:add`인데 실시간 서버에 내부 토큰이 없으니 REST로 저장한 뒤 `postit:saved`를 보낸다) |
