import type { FurnitureLayout, Postit } from "./types.js";

/** Keep notes on the floor at the last world position of a removed furniture item. */
export function preservePostitAnchors(current: FurnitureLayout, next: FurnitureLayout): Postit[] {
  const retained = new Set(next.placements.map(({ instanceId }) => instanceId));
  const removed = new Map(current.placements
    .filter(({ instanceId }) => !retained.has(instanceId))
    .map((placement) => [placement.instanceId, placement]));

  return current.postits.map((postit) => {
    const { anchor } = postit;
    if (anchor.targetType !== "furniture" || typeof anchor.furnitureInstanceId !== "string") return postit;
    const placement = removed.get(anchor.furnitureInstanceId);
    if (!placement) return postit;

    const local = anchor.point as { x: number; z: number };
    const radians = placement.rotationDeg * Math.PI / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    return {
      ...postit,
      anchor: {
        targetType: "floor",
        targetId: null,
        furnitureInstanceId: null,
        point: {
          x: Math.round(placement.position.x + local.x * cos + local.z * sin),
          y: 0,
          z: Math.round(placement.position.z - local.x * sin + local.z * cos),
        },
        normal: { x: 0, y: 1, z: 0 },
      },
    };
  });
}
