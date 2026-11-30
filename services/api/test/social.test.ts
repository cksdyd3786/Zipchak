import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { FIXTURES_DIR, readJsonFile } from "../src/paths.js";
import { startServer, type TestServer } from "./helpers.js";

const analysis = { score: 85, scoreBreakdown: {}, violations: [], reasons: [] };
const engine = { get: vi.fn(), post: vi.fn(async () => ({ analysis, violations: [] })) };
const liveEngineUrl = process.env.ZIPCHAK_POSTIT_TEST_ENGINE_URL;
const owner = { Authorization: "Bearer owner24" };
const roomSample = readJsonFile(join(FIXTURES_DIR, "room.sample.json"));
const layoutSample = { ...(readJsonFile(join(FIXTURES_DIR, "layout.sample.json")) as object), postits: [] };
let server: TestServer;

beforeAll(async () => {
  server = await startServer(createApp({
    config: loadConfig({ ENGINE_URL: liveEngineUrl }),
    engine: liveEngineUrl ? undefined : engine,
  }));
});
afterAll(async () => { await server?.close(); });

async function call(path: string, headers: Record<string, string>, body?: unknown, method = body === undefined ? "GET" : "POST") {
  const response = await fetch(server.url + path, {
    method,
    headers: { ...headers, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

it("saves notes from invited guests, returns them on reload and lets only the owner inspect and apply", async () => {
  const room = await call("/rooms", owner, roomSample);
  expect(room.status).toBe(201);
  const roomPath = `/rooms/${room.body.roomId}`;
  const layout = await call(roomPath + "/layouts", owner, layoutSample);
  expect(layout.status).toBe(201);
  const layoutPath = `/layouts/${layout.body.layoutId}`;
  const guestInvite = await call(roomPath + "/invites", owner, { permission: "postit" });
  const viewInvite = await call(roomPath + "/invites", owner, { permission: "view" });
  expect(guestInvite.status).toBe(201);
  expect(viewInvite.status).toBe(201);
  expect(guestInvite.body.qrPngUrl).toMatch(/^data:image\/png;base64,/);
  const guest = { "X-Invite-Token": guestInvite.body.inviteToken };
  const viewer = { "X-Invite-Token": viewInvite.body.inviteToken };
  expect((await call(`/invites/${guestInvite.body.inviteToken}`, {})).body.layoutId).toBe(layout.body.layoutId);
  expect((await call(roomPath, guest)).status).toBe(200);
  expect((await call("/layouts/lay_other", guest)).status).toBe(404);

  const item = layout.body.placements[0];
  const position = { x: item.position.x + 100, z: item.position.z };
  const note = {
    type: "proposal", text: "책상을 조금 옮겨 봐요", color: "yellow",
    anchor: { targetType: "furniture", targetId: null, furnitureInstanceId: item.instanceId, point: { x: 0, y: 800, z: 0 }, normal: { x: 0, y: 1, z: 0 } },
    proposal: { furnitureInstanceId: item.instanceId, suggestedPosition: position, suggestedRotationDeg: item.rotationDeg },
  };
  expect((await call(layoutPath + "/postits", viewer, note)).status).toBe(403);
  expect((await call(layoutPath + "/postits", guest, { ...note, proposal: { ...note.proposal, furnitureInstanceId: "inst_other" } })).status).toBe(400);

  const [saved, second] = await Promise.all([
    call(layoutPath + "/postits", guest, note),
    call(layoutPath + "/postits", guest, { ...note, text: "두 번째 제안" }),
  ]);
  expect(saved.status).toBe(201);
  expect(second.status).toBe(201);
  const reloaded = await call(layoutPath, guest);
  expect(reloaded.body.postits.map(({ postitId }: { postitId: string }) => postitId)).toEqual(expect.arrayContaining([saved.body.postitId, second.body.postitId]));

  const previewPath = `${layoutPath}/postits/${saved.body.postitId}/preview`;
  expect((await call(previewPath, guest, undefined, "POST")).status).toBe(401);
  expect((await call(previewPath, { Authorization: "Bearer other24" }, undefined, "POST")).status).toBe(403);
  const review = await call(previewPath, owner, undefined, "POST");
  expect(review.status).toBe(200);
  expect(review.body.analysis.score).toEqual(expect.any(Number));
  expect(review.body.previewLayout.placements[0].position).toEqual(position);
  if (!liveEngineUrl) expect(engine.post).toHaveBeenCalledWith("/v1/layouts:validate", expect.objectContaining({ layout: review.body.previewLayout }));
  expect((await call(layoutPath, owner)).body.placements[0].position).toEqual(item.position);

  const payload = { ...review.body.previewLayout, analysis: review.body.analysis };
  expect((await call(layoutPath, guest, payload, "PUT")).status).toBe(401);
  const applied = await call(layoutPath, owner, payload, "PUT");
  expect(applied.status).toBe(200);
  expect(applied.body.version).toBe(review.body.previewLayout.version + 1);
  expect(applied.body.placements[0].position).toEqual(position);
  expect(applied.body.postits).toHaveLength(2);
  expect((await call(layoutPath, owner, payload, "PUT")).status).toBe(409);
  const removed = await call(layoutPath, owner, {
    ...applied.body, placements: applied.body.placements.slice(1),
  }, "PUT");
  expect(removed.status).toBe(200);
  expect(removed.body.postits).toHaveLength(2);
  for (const pin of removed.body.postits) {
    expect(pin).toMatchObject({ resolved: true, anchor: { targetType: "floor", targetId: null, furnitureInstanceId: null, point: { y: 0 } } });
  }
  expect((await call(previewPath, owner, undefined, "POST")).status).toBe(400);
});
