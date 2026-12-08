const { test } = require("node:test");
const assert = require("node:assert/strict");
const { diagnose } = require("../app/diagnosis");

const gb = 1024 ** 3;
function result(cpu, disk, available = 8) {
  const samples = Array.from({ length: 10 }, () => ({
    cpu,
    disk,
    available: available * gb,
    total: 32 * gb,
  }));
  return diagnose(samples, [], true);
}
test("busy disk with available RAM ranks disk users", () => {
  assert.equal(result(18, 92).sort, "disk");
});
test("low available memory and sustained CPU pressure have distinct explanations", () => {
  assert.equal(result(20, 18, 0.8).reason, "memory");
  assert.equal(result(92, 35).sort, "cpu");
});
test("inaccessible counters remain unknown", () => {
  const r = result(25, null);
  assert.equal(r.disk, null);
  assert.equal(r.reason, "partial");
  assert.equal(result(20, 12).reason, "normal");
});
