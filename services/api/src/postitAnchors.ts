import type { FurnitureLayout } from "./types.js";

type Placement = {
  instanceId: string;
  position: { x: number; z: number };
  rotationDeg: number;
};
type AnchoredPostit = {
  resolved: boolean;
  anchor: {
    targetType: string;
    targetId: string | null;
    furnitureInstanceId?: string | null;
    point: { x: number; y: number; z: number };
    normal: { x: number; y: number; z: number };
  };
};

/** 삭제된 가구의 메모를 마지막 배치 위치의 바닥에 남긴다. */
export function moveOrphanedPostits(current: FurnitureLayout, next: FurnitureLayout): unknown[] {
  const remaining = new Set((next.placements as Placement[]).map(({ instanceId }) => instanceId));
  const oldPlacements = new Map((current.placements as Placement[]).map((item) => [item.instanceId, item]));
  return (current.postits as AnchoredPostit[]).map((note) => {
    const { targetType, furnitureInstanceId, point } = note.anchor;
    if (targetType !== "furniture" || !furnitureInstanceId || remaining.has(furnitureInstanceId)) return note;
    const item = oldPlacements.get(furnitureInstanceId);
    if (!item) return note;

    const radians = item.rotationDeg * Math.PI / 180;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    return {
      ...note,
      resolved: true,
      anchor: {
        targetType: "floor",
        targetId: null,
        furnitureInstanceId: null,
        point: {
          x: Math.round(item.position.x + point.x * cosine + point.z * sine),
          y: 0,
          z: Math.round(item.position.z - point.x * sine + point.z * cosine),
        },
        normal: { x: 0, y: 1, z: 0 },
      },
    };
  });
}
