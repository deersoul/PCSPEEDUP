const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { Worksets } = require("../app/worksets");
const { diagnose } = require("../app/diagnosis");

test("projects survive reopening and editing while a registered item is offline", async () => {
  const tmp = path.resolve(".verify");
  await fs.mkdir(tmp, { recursive: true });
  const dir = await fs.mkdtemp(path.join(tmp, "sets-"));
  try {
    const file = path.join(dir, "sets.json"),
      store = new Worksets(file);
    const a = {
      key: "a",
      kind: "server",
      name: "node",
      hint: "TCP 3000",
      pid: 45,
      born: "10",
      sessionOnly: false,
    };
    const b = { ...a, key: "b", hint: "TCP 4000" };
    assert.deepEqual(await store.read(), []);
    const id = await store.save(null, "Portal", ["a"], [a]);
    const reopened = new Worksets(file);
    await reopened.save(id, "Portal", ["a", "b"], [b]);
    const [set] = await reopened.read();
    assert.deepEqual(
      set.items.map((x) => x.key),
      ["a", "b"],
    );
    assert.ok(set.items.every((x) => !("pid" in x) && !("born" in x)));
    await assert.rejects(reopened.save(null, "portal", ["b"], [b]));
    await assert.rejects(reopened.save(id, "Portal", ["unknown"], []));
    assert.deepEqual(await reopened.read(), [set]);
    await reopened.remove(id);
    assert.deepEqual(await reopened.read(), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("comparison uses complete ten-sample means and keeps missing counters unknown", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    cpu: i * 10,
    disk: i === 5 ? null : 90,
    available: 100 + i * 2,
    total: 500,
  }));
  assert.deepEqual(diagnose(rows, [], false).averages, {
    cpu: 45,
    disk: null,
    available: 109,
  });
  assert.equal(diagnose(rows, [], false).available, 118);
});
