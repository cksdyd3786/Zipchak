# apps/web/src/social — 담당 C

포스트잇 레이어(`PostitLayer.tsx`), 게스트 화면(`GuestPage.tsx`), 초대 패널(`InvitePanel.tsx`), 방 유형 공유 카드(`RoomTypeShareCard.tsx`), 방문 소켓 UI를 둔다. 규칙은 `services/realtime/CLAUDE.md`를 따른다. 이 폴더 밖은 B의 영역이다.

## M2-6 방 유형 공유 카드

추천 결과를 보여주는 화면에서 `RoomTypeShareCard`를 렌더링하면 방 유형 이름·요약과 탑뷰 배치가 보인다. `친구 초대하기`에서 권한을 선택해 링크·QR을 발급한 뒤 `이미지로 공유하기`를 누르면 탑뷰와 초대 QR이 포함된 1080×1350 PNG를 Web Share API로 공유한다. 파일 공유를 지원하지 않는 브라우저에서는 PNG를 다운로드한다.

이 컴포넌트는 C 담당 폴더에 준비되어 있다. 추천 결과 화면에서 실제로 보이게 하려면 B 담당 화면이 아래 props를 전달해 렌더링해야 한다. 방은 서버에 저장되어 있어야 하고, `roomId`와 `accessToken`은 초대 API 호출에 사용한다.

카드 모양은 웹 개발 서버를 켠 뒤 `/src/social/share-card-preview.html`에서 샘플 방으로 미리 볼 수 있다. 이 페이지는 화면 미리보기용이며 초대 링크·QR 발급은 실제 저장된 방으로 앱에서 확인한다.

```tsx
<RoomTypeShareCard
  room={room}
  layout={layout}
  roomType={layout.roomType as { name: string; summary: string } | null}
  apiUrl={apiUrl}
  roomId={room.roomId}
  accessToken={accessToken}
/>
```
