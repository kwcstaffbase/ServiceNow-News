import { beforeAll, expect, mock, test } from "bun:test";

// Mock private package and DB before app is loaded
mock.module("@staffbase/staffbase-plugin-sdk", () => ({
  sso: class MockSSOToken {
    getRole() {
      return "user";
    }
  },
}));

mock.module("../db/client.ts", () => ({ db: {} }));

let app: any;

beforeAll(async () => {
  // Cache-bust to re-evaluate `../app.ts` against our local mock.module
  // bindings (Bun's mock.module leaks across files — see reference_bun_mock_module_leak.md).
  app = (await import(`../app.ts?fresh=${Date.now()}-${Math.random()}`)).app;
});

test("GET /health returns 200 with status ok", async () => {
  const res = await app.request("/health");
  expect(res.status).toBe(200);
  const data = (await res.json()) as { status: string; timestamp: string };
  expect(data.status).toBe("ok");
  expect(typeof data.timestamp).toBe("string");
});
