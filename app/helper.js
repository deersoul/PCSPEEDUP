const { spawn } = require("node:child_process");
const path = require("node:path");
const readline = require("node:readline");
const { app } = require("electron");

function launch(command, args = []) {
  const dir = app.isPackaged
    ? process.resourcesPath
    : path.resolve(__dirname, "../native/bin");
  return spawn(path.join(dir, "GymHelper.exe"), [command, ...args], {
    cwd: dir,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

function run(command, { args, input, onRow } = {}) {
  return new Promise((resolve, reject) => {
    const child = launch(command, args);
    const lines = readline.createInterface({ input: child.stdout });
    let last,
      error = "",
      parseError;
    const timer = setTimeout(
      () => child.kill(),
      command === "ram" ? 300000 : 120000,
    );
    lines.on("line", (line) => {
      try {
        last = JSON.parse(line);
        onRow?.(last);
      } catch (e) {
        parseError = e;
        child.kill();
      }
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      error = (error + chunk).slice(-2048);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0 && last !== undefined && !parseError) resolve(last);
      else
        reject(
          new Error(
            error.trim() ||
              "Windows 작업을 완료하지 못했습니다. 다시 시도해 주세요.",
          ),
        );
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input === undefined ? "" : JSON.stringify(input));
  });
}
module.exports = { launch, run };
