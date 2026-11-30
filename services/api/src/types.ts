// 본문 구조의 원본은 packages/schema/*.schema.json 이다. 전체 타입은 나중에 json-schema-to-typescript 로 생성하고,
// 여기에는 API 코드가 실제로 읽는 필드만 적는다. ajv 검증을 통과한 값에만 이 타입을 붙인다.

export interface RoomData {
  roomId: string;
  ownerId: string;
  name: string;
  source: "lidar" | "manual" | "template" | "floorplan";
  floorPolygon: { x: number; z: number }[];
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
}

export interface Actor {
  type: "user" | "guest" | "engine";
  id: string;
  displayName: string;
}

/** furniture-layout.schema.json properties.postits.items (M5-2) */
export interface Postit {
  postitId: string;
  type: "guestbook" | "proposal";
  proposal?: { furnitureInstanceId: string; suggestedPosition: { x: number; z: number }; suggestedRotationDeg: 0 | 90 | 180 | 270 } | null;
  author: Actor;
  text: string;
  color: string;
  anchor: Record<string, unknown>;
  createdAt: string;
  resolved: boolean;
  [key: string]: unknown;
}

export interface Placement {
  instanceId: string;
  position: { x: number; z: number };
  rotationDeg: number;
  catalogItemId?: string | null;
  [key: string]: unknown;
}

export interface FurnitureLayout {
  layoutId: string;
  roomId: string;
  version: number;
  kind: "ai_recommendation" | "user_saved";
  createdBy: Actor;
  placements: Placement[];
  postits: Postit[];
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
}

export interface MarketFurnitureItem {
  itemId: string;
  category: string;
  status: "available" | "unavailable";
  price: { amount: number; currency: "KRW" };
  dimensions: { width: number; depth: number; height: number };
  [key: string]: unknown;
}
