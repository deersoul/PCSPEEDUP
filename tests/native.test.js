const { test } = require("node:test");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");

test("startup toggles persist, preserve registrations and affect only the selected source", () => {
  const root = path.resolve(".verify");
  fs.mkdirSync(root, { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, "startup-"));
  const folder = path.join(dir, "Startup");
  fs.mkdirSync(folder);
  const exe = path.join(dir, "StartupFixture.exe");
  const compiler = path.join(
    process.env.SystemRoot,
    "Microsoft.NET/Framework64/v4.0.30319/csc.exe",
  );
  try {
    execFileSync(compiler, [
      "/nologo",
      "/platform:x64",
      "/out:" + exe,
      path.resolve("native/Startup.cs"),
      path.resolve("tests/StartupFixture.cs"),
    ]);
    assert.equal(
      execFileSync(exe, [folder], { encoding: "utf8" }).trim(),
      "OK",
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Windows cleanup checks file identity, temporary attribute, age, location and exclusive access", () => {
  const root = path.resolve(".verify");
  fs.mkdirSync(root, { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, "files-"));
  const exe = path.join(dir, "Fixture.exe");
  const compiler = path.join(
    process.env.SystemRoot,
    "Microsoft.NET/Framework64/v4.0.30319/csc.exe",
  );
  try {
    execFileSync(compiler, [
      "/nologo",
      "/platform:x64",
      "/reference:System.Web.Extensions.dll",
      "/out:" + exe,
      path.resolve("native/TempFiles.cs"),
      path.resolve("tests/TempFixture.cs"),
    ]);
    assert.equal(execFileSync(exe, [dir], { encoding: "utf8" }).trim(), "OK");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("focus mode lowers only the test sync process and restores its priority on input closure", () => {
  const root = path.resolve(".verify");
  fs.mkdirSync(root, { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, "focus-"));
  const exe = path.join(dir, "OneDrive.exe");
  const compiler = path.join(
    process.env.SystemRoot,
    "Microsoft.NET/Framework64/v4.0.30319/csc.exe",
  );
  try {
    execFileSync(compiler, [
      "/nologo",
      "/platform:x64",
      "/main:FocusFixture",
      "/reference:System.Management.dll",
      "/reference:System.Web.Extensions.dll",
      "/out:" + exe,
      ...fs
        .readdirSync("native")
        .filter((f) => f.endsWith(".cs"))
        .map((f) => path.resolve("native", f)),
      path.resolve("tests/FocusFixture.cs"),
    ]);
    const lines = execFileSync(exe, { encoding: "utf8", timeout: 25000 })
      .trim()
      .split(/\r?\n/)
      .map((s) => JSON.parse(s));
    assert.deepEqual(lines[0].names, ["OneDrive"]);
    assert.deepEqual(lines[1].failures, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
