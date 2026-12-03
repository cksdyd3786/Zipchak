# apps/web/src/social — 담당 C

포스트잇 레이어(`PostitLayer.tsx`), 게스트 화면(`GuestPage.tsx`), 초대 패널(`InvitePanel.tsx`), 방 유형 공유 카드(`RoomTypeShareCard.tsx`), 방문 소켓 UI를 둔다. 규칙은 `services/realtime/CLAUDE.md`를 따른다. 이 폴더 밖은 B의 영역이다.

## M2-6 방 유형 공유 카드

추천 결과를 보여주는 화면에서 `RoomTypeShareCard`를 렌더링하면 방 이름과 유형 이름·설명이 카드로 보이고, `친구 초대하기`를 눌러 초대 권한 선택과 링크·QR 발급으로 이어진다. 부모 화면은 방 유형과 `apiUrl`, `roomId`, `accessToken`을 전달한다.

```tsx
<RoomTypeShareCard
  roomName={room.name}
  roomType={layout.roomType as { name: string; summary: string } | null}
  apiUrl={apiUrl}
  roomId={room.roomId}
  accessToken={accessToken}
/>
```
