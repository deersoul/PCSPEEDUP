const GiB = 1024 ** 3;

function mean(samples, key) {
  const values = samples.map((s) => s[key]).filter(Number.isFinite);
  return values.length
    ? values.reduce((a, b) => a + b, 0) / values.length
    : null;
}

function diagnose(samples, apps, diskCounters) {
  const last = samples.at(-1);
  const cpu = mean(samples, "cpu");
  const disk = mean(samples, "disk");
  const lowMemory =
    last.available < Math.min(2 * GiB, last.total * 0.12) ||
    last.available < Math.min(4 * GiB, last.total * 0.05);
  let reason = "normal";
  if (lowMemory) reason = "memory";
  else if (
    disk !== null &&
    disk >= 75 &&
    (cpu === null || disk >= cpu || cpu < 80)
  )
    reason = "disk";
  else if (cpu !== null && cpu >= 80) reason = "cpu";
  else if (cpu === null || disk === null) reason = "partial";
  const sort = ["cpu", "disk"].includes(reason) ? reason : "memory";
  return {
    cpu,
    disk,
    available: last.available,
    averages: Object.fromEntries(
      ["cpu", "disk", "available"].map((key) => [
        key,
        samples.length === 10 && samples.every((s) => Number.isFinite(s[key]))
          ? mean(samples, key)
          : null,
      ]),
    ),
    total: last.total,
    reason,
    sort,
    diskCounters,
    apps: apps.filter((a) => a.memory > 0 || a.cpu > 0 || a.disk > 0),
  };
}
module.exports = { diagnose };
