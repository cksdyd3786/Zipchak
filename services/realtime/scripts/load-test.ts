import assert from "node:assert/strict";
import { once } from "node:events";
import { io, type Socket } from "socket.io-client";

const origin = process.env.REALTIME_URL ?? "http://localhost:4100";
const layoutId = `lay_load_${Date.now()}`;
const sockets: Socket[] = [];

async function join() {
  const socket = io(new URL("/room", origin).href, { reconnection: false });
  sockets.push(socket);
  const result = await socket.timeout(3000).emitWithAck("room:join", { layoutId, token: "test", demo: true });
  assert.equal(result.layoutId, layoutId, "Start realtime with REALTIME_ALLOW_DEMO=1");
  return result.readOnly as boolean;
}

try {
  await Promise.all(Array.from({ length: 5 }, async () => assert.equal(await join(), false)));
  const sender = sockets[0];
  const start = performance.now();
  const arrivals = sockets.slice(1).map(async (socket) => {
    const [event] = await once(socket, "presence:broadcast", { signal: AbortSignal.timeout(3000) });
    assert.equal(event.visitorId, sender.id);
    assert.deepEqual(event.position, { x: 180, y: 0, z: 230 });
    return Math.ceil(performance.now() - start);
  });
  sender.emit("presence:update", { position: { x: 180, y: 0, z: 230 }, yawDeg: 90, viewMode: "quarter" });
  const delays = await Promise.all(arrivals);
  assert.ok(delays.every((delay) => delay <= 300), "Presence took more than 300ms");
  console.log(`5 visitors; movement delay: ${delays.join(", ")} ms`);

  for (let index = 5; index < 10; index++) assert.equal(await join(), false);
  assert.equal(await join(), true);
  const promotion = once(sockets[10], "room:access", { signal: AbortSignal.timeout(3000) });
  sender.disconnect();
  assert.deepEqual(await promotion, [{ readOnly: false }]);
  console.log("11th visitor entered read-only and regained access when a slot opened.");
} finally {
  for (const socket of sockets) socket.disconnect();
}
