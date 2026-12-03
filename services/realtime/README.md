# services/realtime — 실시간 방문·포스트잇 (담당 C)

```bash
npm install
npm run dev   # :4100
```

규칙과 담당 기능은 `CLAUDE.md`, 이벤트 계약은 `docs/api.md`.

## M5-4 로컬 검증

API와 실시간 서버의 실행 환경에 같은 `REALTIME_INTERNAL_TOKEN` 값을 넣어야
소켓으로 포스트잇을 저장하거나 해결 처리할 수 있다. API 기본 주소는
`http://localhost:4000`이고 실시간 서버에서 `API_URL`로 바꿀 수 있다.

격리된 로컬 환경에서는 `REALTIME_ALLOW_DEMO=1`로 실시간 서버를 실행한 뒤
`npm run load-test`로 5명 동시 접속의 위치 전달 지연과 11번째 입장 제한을 확인한다.
테스트 주소의 기본값은 `http://localhost:4100`이고 `REALTIME_URL`로 바꿀 수 있다.
