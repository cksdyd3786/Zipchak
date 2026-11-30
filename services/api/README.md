# services/api — REST API (담당 E)

```bash
npm install
cp .env.example .env   # 선택. 없으면 기본값 (PORT 4000, CORS_ORIGIN http://localhost:5173, ENGINE_URL http://localhost:8000, PUBLIC_WEB_URL http://localhost:5173)
npm run dev            # 실제 서버 (:4000)
npm test               # vitest
npm run build          # tsc → dist/ (npm start 로 실행)
npm run mock           # docs/openapi.yaml 기반 Mock 서버 (:4000) — 아직 구현 안 된 경로용
```

```bash
curl localhost:4000/health
curl localhost:4000/templates                              # M1-3 원룸 템플릿 3종
curl "localhost:4000/catalog?category=desk&maxWidth=1200"  # M3-1 카탈로그 (category·maxWidth·maxDepth·maxPrice)
curl localhost:4000/catalog/cat_desk_micke_730             # 상품 하나 (품절이어도 200, 없으면 404)
curl localhost:4000/questions                               # M2-1 취향 질문 (엔진 프록시, 엔진이 :8000 에 떠 있어야 함)
curl -X POST localhost:4000/rooms/room_01J0TEMPLATE04PYSTUDIO00/recommend \
  -H "content-type: application/json" -d '{"answers":{"deskHours":"gt4"}}'   # M2-1 배치안 3개 (지금은 템플릿 방만)
curl -X POST localhost:4000/rooms -H "authorization: Bearer demo" \
  -H "content-type: application/json" -d @room-create.json      # M0-2 방 저장 (roomId·ownerId·시간은 서버가 채움)
curl localhost:4000/rooms -H "authorization: Bearer demo"       # M0-2 내 방 목록
curl -X POST localhost:4000/rooms/<roomId>/invites -H "authorization: Bearer demo"   -H "content-type: application/json" -d '{"permission":"postit"}'   # M5-1 초대 링크·QR (기본 7일, expiresIn 초 ≥ 60)
curl localhost:4000/invites/<inviteToken>                       # M5-1 게스트 입장 (인증 없음) → roomId·layoutId·permission·guestId
curl localhost:4000/rooms/<roomId> -H "x-invite-token: <inviteToken>"   # 게스트는 초대의 방·배치안만 읽기
```

- 템플릿·카탈로그는 시작할 때 `packages/schema/fixtures/`에서 읽어 스키마로 검증한다. 틀린 파일이 있으면 서버가 뜨지 않는다. (DB 적재는 #14 후속)
- 엔진 프록시(`/questions`, `/rooms/:roomId/recommend`)는 `ENGINE_URL`의 엔진을 부른다. 엔진이 꺼져 있거나 10초 안에 답이 없으면 502 `ENGINE_UNAVAILABLE`. 방은 아직 템플릿에서만 찾고(#13 이후 저장된 방), 결과는 저장하지 않는다.
- 방·배치안(`/rooms`, `/rooms/:roomId/layouts`, `/layouts/:layoutId`)은 **메모리**에 저장한다 — 서버를 다시 켜면 비워진다 (Postgres 는 후속). 로그인(#12) 전이라 `Authorization: Bearer <아무 값>`이면 그 값이 사용자다 (`demo` → `user_demo`). 남의 방은 404, 남의 배치안 PUT 은 403, version 이 다르면 409.
- 초대(`/rooms/:roomId/invites`, `/invites/:inviteToken`, `/invites/:inviteToken/qr.png`)도 **메모리**에 저장한다. 방 주인만 만들 수 있고(남의 방·배치안 없는 방은 404), `layoutId`는 만들 때 방의 최신 배치안으로 고정된다. `url` = `PUBLIC_WEB_URL` + `/v/<inviteToken>`, `qrPngUrl` = `PUBLIC_API_URL`(없으면 요청 Host) + `/invites/<inviteToken>/qr.png` (API가 PNG를 만든다). 없는 초대 404, 만료 410 `EXPIRED_INVITE`.
- 포스트잇(M5-2)은 배치안의 `postits[]` 안에 **메모리**로 저장한다. `POST /layouts/:layoutId/postits` = 주인(Bearer) 또는 `permission=postit` 게스트(`X-Invite-Token`, author id 는 초대 토큰마다 고정 `guest_<sha256 앞 26자>`, 이름 "손님"). 붙여도 `version` 은 그대로고 `updatedAt` 만 바뀐다(PUT 과 서로 덮어쓰지 않음). `POST .../postits/:postitId/preview` = 주인만, 엔진 `/v1/layouts:validate` 로 검사하고 저장하지 않는다(엔진 다운 502). `POST /internal/postits` = 실시간 서버(C) 전용, `X-Internal-Token` 이 `REALTIME_INTERNAL_TOKEN` 과 같아야 한다(비어 있으면 항상 401).
- 게스트는 `X-Invite-Token: <inviteToken>`으로 `GET /rooms/:roomId`, `GET /layouts/:layoutId`만 쓸 수 있다 — 그 초대의 방·배치안이 아니면 404, 만료 410, 없는 토큰 401. 그 밖의 경로(쓰기 전부, 목록)에 초대 토큰만 오면 403. `Authorization`이 같이 오면 Bearer로 판단한다.
- 에러는 항상 `{ "error": { "code", "message", "details" } }`. 스키마 검증 실패는 400 `VALIDATION_FAILED`, `details.errors[]`에 `{ path, message }`.

구조: `src/app.ts`(createApp — 라우트 조립) · `src/index.ts`(listen) · `src/config.ts` · `src/errors.ts` · `src/schema.ts`(ajv) · `src/store.ts`(저장소) · `src/auth.ts`(임시 Bearer) · `src/guest.ts`(X-Invite-Token) · `src/routes/*`.
규칙과 담당 기능은 `CLAUDE.md`, 계약은 `docs/openapi.yaml`(요약 `docs/api.md`).
