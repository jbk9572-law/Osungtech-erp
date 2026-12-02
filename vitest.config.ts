import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // DB 시험(pglite)은 시험마다 스키마를 새로 올려서 느린 CI 에서 기본 5초를 넘길 수 있다 — 제한만 넉넉히(로직은 그대로).
    testTimeout: 60000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
