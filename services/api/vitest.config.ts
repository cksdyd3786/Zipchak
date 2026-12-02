// TEST_DATABASE_URL 이 있으면 PrismaStore 테스트도 돈다 (test/stores.ts). 한 DB 를 같이 쓰므로 그때는 파일을 하나씩 돌리고,
// Neon 이 깨어나는 시간·왕복 지연을 생각해 제한 시간을 늘린다.
import { defineConfig } from "vitest/config";
import { readDbEnv } from "./test/env.js";

const withDb = Boolean(readDbEnv().TEST_DATABASE_URL);

export default defineConfig({
  test: {
    globalSetup: ["./test/globalSetup.ts"],
    fileParallelism: !withDb,
    testTimeout: withDb ? 30_000 : 5_000,
    hookTimeout: withDb ? 60_000 : 10_000,
  },
});
