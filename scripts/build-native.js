const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

process.chdir(path.resolve(__dirname, ".."));
fs.mkdirSync("native/bin", { recursive: true });
const compiler = path.join(
  process.env.SystemRoot,
  "Microsoft.NET/Framework64/v4.0.30319/csc.exe",
);
execFileSync(
  compiler,
  [
    "/nologo",
    "/optimize+",
    "/platform:x64",
    "/target:exe",
    "/reference:System.Web.Extensions.dll",
    "/reference:System.Management.dll",
    "/out:native/bin/GymHelper.exe",
    ...fs
      .readdirSync("native")
      .filter((f) => f.endsWith(".cs"))
      .map((f) => path.join("native", f)),
  ],
  { stdio: "inherit" },
);
execFileSync(
  compiler,
  [
    "/nologo",
    "/optimize+",
    "/platform:x64",
    "/target:winexe",
    "/out:native/bin/StartupSetting.exe",
    path.resolve("native/Startup.cs"),
    path.resolve("native/elevated/StartupSetting.cs"),
  ],
  { stdio: "inherit" },
);
execFileSync(
  compiler,
  [
    "/nologo",
    "/optimize+",
    "/platform:x64",
    "/target:winexe",
    "/out:native/bin/RamCache.exe",
    path.resolve("native/elevated/RamCache.cs"),
  ],
  { stdio: "inherit" },
);
