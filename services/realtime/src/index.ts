// 집착 실시간 서버 진입점 (담당 C)
// 계약: docs/api.md 의 "Socket.io 이벤트" 표. 영속 저장은 API(E)의 /internal/* 로만 한다.
import { Server } from "socket.io";

const port = Number(process.env.REALTIME_PORT ?? 4100);
const io = new Server(port, { cors: { origin: "*" } });
const room = io.of("/room");
const apiUrl = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");

async function getGuestLayout(layoutId: string, token: string) {
  try {
    const response = await fetch(`${apiUrl}/layouts/${encodeURIComponent(layoutId)}`, {
      headers: { "X-Invite-Token": token },
      signal: AbortSignal.timeout(2000),
    });
    if (response.ok) return await response.json() as { postits: Array<{ postitId: string }> };
  } catch {
    // An unavailable API and a rejected invitation both prevent joining.
  }
}


room.on("connection", (socket) => {
  let activeRoom: string | undefined;
  let guestSession: { layoutId: string; token: string } | undefined;
  let joinAttempt = 0;
  let displayName = "방문자";
  let lastSent = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  type Movement = { position: { x: number; y: number; z: number }; yawDeg: number };
  let pending: Movement | undefined;

  function resetMovement() {
    clearTimeout(timer);
    timer = undefined;
    pending = undefined;
    lastSent = -Infinity;
  }

  function broadcast() {
    timer = undefined;
    if (!activeRoom || !pending) return;
    lastSent = performance.now();
    socket.to(activeRoom).emit("presence:broadcast", {
      visitorId: socket.id, displayName, ...pending,
    });
    pending = undefined;
  }

  socket.on(
    "room:join",
    async (
      request: { layoutId: string; token: string; displayName?: string; demo?: boolean },
      reply?: (result: { layoutId: string } | { error: string }) => void,
    ) => {
      if (typeof request?.layoutId !== "string" || !request.layoutId.trim() || typeof request.token !== "string") return;
      const attempt = ++joinAttempt;
      const { layoutId, token } = request;
      const demo = request.demo === true && token === "test" && process.env.REALTIME_ALLOW_DEMO === "1";
      if (!demo && !await getGuestLayout(layoutId, token)) {
        if (typeof reply === "function") reply({ error: "FORBIDDEN" });
        return;
      }
      if (!socket.connected || joinAttempt !== attempt) return;
      const nextRoom = (demo ? "demo:" : "layout:") + layoutId;
      if (activeRoom !== nextRoom) {
        if (activeRoom) {
          socket.to(activeRoom).emit("presence:left", socket.id);
          socket.leave(activeRoom);
        }
        resetMovement();
        socket.join(nextRoom);
        activeRoom = nextRoom;
      }
      guestSession = demo ? undefined : { layoutId, token };
      displayName = typeof request.displayName === "string"
        ? request.displayName.trim().slice(0, 40) || "방문자" : "방문자";
      if (typeof reply === "function") {
        reply({ layoutId });
      }
    },
  );

  socket.on("presence:update", (movement: Movement) => {
    if (!activeRoom || !movement?.position) return;
    const { x, y, z } = movement.position;
    const { yawDeg } = movement;
    if (![x, y, z, yawDeg].every(Number.isFinite)) return;
    pending = { position: { x, y, z }, yawDeg };
    if (timer) return;
    const remaining = Math.ceil(100 - (performance.now() - lastSent));
    if (remaining <= 0) broadcast();
    else timer = setTimeout(broadcast, remaining);
  });
  socket.on("disconnecting", () => {
    if (activeRoom) socket.to(activeRoom).emit("presence:left", socket.id);
    resetMovement();
  });
  socket.on("postit:saved", async (postitId: unknown) => {
    const session = guestSession;
    const targetRoom = activeRoom;
    if (!session || !targetRoom || typeof postitId !== "string" || !postitId.startsWith("pin_")) return;
    const layout = await getGuestLayout(session.layoutId, session.token);
    if (!socket.connected || guestSession !== session) return;
    const postit = layout?.postits?.find((item) => item.postitId === postitId);
    if (postit) socket.to(targetRoom).emit("postit:added", postit);
  });
});

console.log(`[realtime] listening on :${port}`);
