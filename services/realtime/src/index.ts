// 영속 저장은 API(E)의 /internal/* 에 위임한다.
import { createHash } from "node:crypto";
import { Server } from "socket.io";

const port = Number(process.env.REALTIME_PORT ?? 4100);
const io = new Server(port, { cors: { origin: "*" } });
const room = io.of("/room");
const apiUrl = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");
const internalToken = process.env.REALTIME_INTERNAL_TOKEN;
const visitorLimit = 10;

type Movement = { position: { x: number; y: number; z: number }; yawDeg: number };
type Visitor = Movement & { visitorId: string; displayName: string };
type Layout = { roomId: string; postits: Array<{ postitId: string }> };
type Session = {
  layoutId: string;
  token: string;
  role: "owner" | "guest" | "demo";
  mayWrite: boolean;
  ownerId?: string;
};
type ErrorCode = "FORBIDDEN" | "ROOM_FULL" | "SAVE_FAILED" | "REST_REQUIRED";
type Reply = (result: { postit: unknown } | { error: ErrorCode }) => void;

async function api(path: string, options?: RequestInit) {
  try {
    return await fetch(apiUrl + path, { ...options, signal: AbortSignal.timeout(2500) });
  } catch {
    return undefined;
  }
}

async function read<T>(path: string, headers?: Record<string, string>): Promise<T | undefined> {
  const response = await api(path, { headers });
  if (response?.ok) return response.json() as Promise<T>;
}

function layoutPath(layoutId: string) {
  return "/layouts/" + encodeURIComponent(layoutId);
}

async function authorize(layoutId: string, token: string, owner: boolean) {
  if (owner) {
    const headers = { Authorization: "Bearer " + token };
    const layout = await read<Layout>(layoutPath(layoutId), headers);
    if (!layout) return;
    const ownedRoom = await read<{ ownerId: string }>("/rooms/" + encodeURIComponent(layout.roomId), headers);
    if (!ownedRoom) return;
    return { layout, session: { layoutId, token, role: "owner", mayWrite: true, ownerId: ownedRoom.ownerId } satisfies Session };
  }

  const invite = await read<{ layoutId: string; permission: "view" | "postit" }>("/invites/" + encodeURIComponent(token));
  if (invite?.layoutId !== layoutId) return;
  const layout = await read<Layout>(layoutPath(layoutId), { "X-Invite-Token": token });
  if (!layout) return;
  return { layout, session: { layoutId, token, role: "guest", mayWrite: invite.permission === "postit" } satisfies Session };
}

function updateCapacity(roomName: string) {
  let visitors = 0;
  for (const id of room.adapter.rooms.get(roomName) ?? []) {
    const socket = room.sockets.get(id);
    if (!socket?.data.role || socket.data.role === "owner") continue;
    const readOnly = ++visitors > visitorLimit;
    if (socket.data.readOnly === readOnly) continue;
    socket.data.readOnly = readOnly;
    socket.emit("room:access", { readOnly });
  }
}

room.on("connection", (socket) => {
  let activeRoom: string | undefined;
  let session: Session | undefined;
  let joinAttempt = 0;
  let displayName = "방문자";
  let lastSent = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Movement | undefined;
  let saving = false;

  function leaveRoom() {
    clearTimeout(timer);
    timer = undefined;
    pending = undefined;
    lastSent = -Infinity;
    if (!activeRoom) return;
    const previous = activeRoom;
    if (socket.data.visitor) socket.to(previous).emit("presence:left", socket.id);
    socket.leave(previous);
    activeRoom = undefined;
    socket.data.visitor = undefined;
    updateCapacity(previous);
  }

  function broadcast() {
    timer = undefined;
    if (!activeRoom || !pending || socket.data.readOnly) return;
    lastSent = performance.now();
    const visitor: Visitor = { visitorId: socket.id, displayName, ...pending };
    socket.data.visitor = visitor;
    socket.to(activeRoom).emit("presence:broadcast", visitor);
    pending = undefined;
  }

  socket.on("room:join", async (
    request: { layoutId: string; token: string; displayName?: string; demo?: boolean; role?: "owner" },
    reply?: (result: { layoutId: string; readOnly: boolean } | { error: string }) => void,
  ) => {
    if (typeof request?.layoutId !== "string" || !request.layoutId.trim() || typeof request.token !== "string") return;
    const attempt = ++joinAttempt;
    const { layoutId, token } = request;
    const demo = request.demo === true && token === "test" && process.env.REALTIME_ALLOW_DEMO === "1";
    const access = demo ? { layout: null, session: { layoutId, token, role: "demo", mayWrite: false } satisfies Session }
      : await authorize(layoutId, token, request.role === "owner").catch(() => undefined);
    if (!socket.connected || joinAttempt !== attempt) return;
    if (!access) {
      if (typeof reply === "function") reply({ error: "FORBIDDEN" });
      else socket.emit("error", { code: "FORBIDDEN", message: "이 배치안에 입장할 수 없습니다." });
      return;
    }
    const nextRoom = (demo ? "demo:" : "layout:") + layoutId;
    if (activeRoom !== nextRoom) {
      leaveRoom();
      socket.join(nextRoom);
      activeRoom = nextRoom;
    }
    session = access.session;
    displayName = typeof request.displayName === "string" ? request.displayName.trim().slice(0, 40) || "방문자" : "방문자";
    socket.data.role = session.role;
    if (session.role === "owner") socket.data.readOnly = false;
    updateCapacity(nextRoom);
    const visitors = [...(room.adapter.rooms.get(nextRoom) ?? [])]
      .filter((id) => id !== socket.id)
      .flatMap((id) => {
        const visitor = room.sockets.get(id)?.data.visitor as Visitor | undefined;
        return visitor ? [visitor] : [];
      });
    socket.emit("room:state", { layout: access.layout, visitors });
    if (typeof reply === "function") reply({ layoutId, readOnly: Boolean(socket.data.readOnly) });
  });

  socket.on("presence:update", (movement: Movement) => {
    if (!activeRoom || socket.data.readOnly || !movement?.position) return;
    const { x, y, z } = movement.position;
    const { yawDeg } = movement;
    if (![x, y, z, yawDeg].every(Number.isFinite)) return;
    pending = { position: { x, y, z }, yawDeg };
    if (timer) return;
    const remaining = Math.ceil(100 - (performance.now() - lastSent));
    if (remaining <= 0) broadcast();
    else timer = setTimeout(broadcast, remaining);
  });

  socket.on("disconnecting", leaveRoom);

  function reportPostit(reply: Reply | undefined, result: Parameters<Reply>[0]) {
    if (typeof reply === "function") reply(result);
    else if ("error" in result) socket.emit("error", { code: result.error, message: result.error });
  }

  socket.on("postit:add", async (draft: unknown, reply?: Reply) => {
    const joined = session;
    const target = activeRoom;
    if (!joined?.mayWrite || !target || !draft || typeof draft !== "object" || Array.isArray(draft)) {
      reportPostit(reply, { error: "FORBIDDEN" });
      return;
    }
    if (socket.data.readOnly) {
      reportPostit(reply, { error: "ROOM_FULL" });
      return;
    }
    if (!internalToken) {
      reportPostit(reply, { error: "REST_REQUIRED" });
      return;
    }
    if (saving) {
      reportPostit(reply, { error: "SAVE_FAILED" });
      return;
    }

    saving = true;
    try {
      const access = await authorize(joined.layoutId, joined.token, joined.role === "owner");
      if (!access?.session.mayWrite || session !== joined || !socket.connected) {
        reportPostit(reply, { error: "FORBIDDEN" });
        return;
      }
      if (socket.data.readOnly) {
        reportPostit(reply, { error: "ROOM_FULL" });
        return;
      }
      const author = joined.role === "owner"
        ? { type: "user", id: access.session.role === "owner" ? access.session.ownerId : undefined, displayName: "방 주인" }
        : { type: "guest", id: "guest_" + createHash("sha256").update(joined.token).digest("hex").slice(0, 26), displayName: "손님" };
      const response = await api("/internal/postits", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Internal-Token": internalToken },
        body: JSON.stringify({ layoutId: joined.layoutId, postit: { ...draft, author } }),
      });
      if (!response?.ok) {
        reportPostit(reply, { error: "SAVE_FAILED" });
        return;
      }
      const postit: unknown = await response.json();
      room.to(target).emit("postit:added", postit);
      reportPostit(reply, { postit });
    } catch {
      reportPostit(reply, { error: "SAVE_FAILED" });
    } finally {
      saving = false;
    }
  });

  // REST fallback can publish an already committed note. It cannot write data.
  socket.on("postit:saved", async (postitId: unknown) => {
    const joined = session;
    const target = activeRoom;
    if (!joined?.mayWrite || !target || socket.data.readOnly || typeof postitId !== "string" || !postitId.startsWith("pin_")) return;
    const access = await authorize(joined.layoutId, joined.token, joined.role === "owner").catch(() => undefined);
    if (!access?.session.mayWrite || session !== joined || !socket.connected || socket.data.readOnly) return;
    const postit = access.layout.postits.find((item) => item.postitId === postitId);
    if (postit) socket.to(target).emit("postit:added", postit);
  });

  socket.on("postit:resolve", async (request: { postitId?: unknown }, reply?: Reply) => {
    const joined = session;
    const target = activeRoom;
    if (joined?.role !== "owner" || !target || typeof request?.postitId !== "string" || !request.postitId.startsWith("pin_")) {
      reportPostit(reply, { error: "FORBIDDEN" });
      return;
    }
    if (!internalToken) {
      reportPostit(reply, { error: "SAVE_FAILED" });
      return;
    }
    const response = await api("/internal" + layoutPath(joined.layoutId) + "/postits/" + encodeURIComponent(request.postitId) + "/resolve", {
      method: "POST",
      headers: { "X-Internal-Token": internalToken, Authorization: "Bearer " + joined.token },
    });
    if (!response?.ok) {
      reportPostit(reply, { error: response?.status === 403 || response?.status === 401 ? "FORBIDDEN" : "SAVE_FAILED" });
      return;
    }
    try {
      const postit: unknown = await response.json();
      room.to(target).emit("postit:resolved", postit);
      reportPostit(reply, { postit });
    } catch {
      reportPostit(reply, { error: "SAVE_FAILED" });
    }
  });
});

console.log(`[realtime] listening on :${port}`);
