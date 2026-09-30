import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createUsageStatsService } from "./usageStatsService.js";

afterEach(() => {
  mock.restoreAll();
});

function createService() {
  return createUsageStatsService({
    tcodeAgentService: { getAppUsageStats: mock.fn(async () => ({}) as never) },
  });
}

test("权益快照固定为未认证空值，且不发起任何网络请求", async () => {
  const fetchSpy = mock.method(globalThis, "fetch", async () => {
    throw new Error("权益快照不应访问网络");
  });

  const snapshot = await createService().getEntitlementSnapshot();

  assert.equal(snapshot.authenticated, false);
  assert.equal(snapshot.unavailableReason, "unavailable");
  assert.equal(snapshot.quota, null);
  assert.equal(snapshot.subscription, null);
  assert.equal(fetchSpy.mock.callCount(), 0);
});

test("套餐用量与重置类接口固定报不支持，不回退到远端服务", async () => {
  const fetchSpy = mock.method(globalThis, "fetch", async () => {
    throw new Error("套餐接口不应访问网络");
  });
  const service = createService();
  const request = {} as never;

  await assert.rejects(
    service.getCodingPlanUsageSnapshot(request),
    /official_coding_plan_unsupported/u,
  );
  await assert.rejects(
    service.getCodingPlanResetStatus(request),
    /official_coding_plan_unsupported/u,
  );
  await assert.rejects(service.useCodingPlanReset(request), /official_coding_plan_unsupported/u);
  await assert.rejects(service.getSnapshot(request), /official_coding_plan_unsupported/u);
  assert.equal(fetchSpy.mock.callCount(), 0);
});
