const { app, BrowserWindow, ipcMain, Menu, session } = require("electron");
const path = require("node:path");
const os = require("node:os");
const { randomUUID } = require("node:crypto");
const { pathToFileURL } = require("node:url");
const readline = require("node:readline");
const { run, launch } = require("./helper");
const { diagnose } = require("./diagnosis");
const { Worksets } = require("./worksets");
const store = () =>
  new Worksets(path.join(app.getPath("userData"), "worksets.json"));
let devSnapshot;

const page = path.join(__dirname, "ui/index.html");
let win,
  busy = false,
  preview,
  windows,
  focus;
function send(channel, value) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, value);
}
function route(name, handler) {
  ipcMain.handle(name, async (event, ...args) => {
    if (
      event.sender !== win?.webContents ||
      event.senderFrame !== event.sender.mainFrame ||
      event.senderFrame.url !== pathToFileURL(page).href
    )
      throw new Error("잘못된 요청입니다.");
    if (busy) throw new Error("진행 중인 작업이 끝난 뒤 다시 시도해 주세요.");
    busy = true;
    try {
      return await handler(...args);
    } finally {
      busy = false;
    }
  });
}
route("overview", async () => {
  let sample;
  await run("quick", {
    onRow(row) {
      if (row.kind === "sample") sample = row;
    },
  });
  return {
    sample,
    host: os.hostname(),
    total: os.totalmem(),
    version: app.getVersion(),
  };
});
route("diagnose", async () => {
  const samples = [];
  const done = await run("diagnose", {
    onRow(row) {
      if (row.kind === "sample") {
        samples.push(row);
        send("sample", row);
      }
    },
  });
  if (samples.length !== 10 || done.kind !== "done")
    throw new Error("측정이 중단되었습니다.");
  return diagnose(samples, done.apps, done.diskCounters);
});
route("ram-info", () => run("ram-info"));
route("ram-clean", () => run("ram"));
route("temp-scan", async () => {
  preview = null;
  const scan = await run("scan");
  preview = { id: randomUUID(), entries: scan.entries };
  return {
    id: preview.id,
    count: scan.entries.length,
    bytes: scan.entries.reduce((n, f) => n + f.size, 0),
    root: scan.root,
    limited: scan.limited,
    skipped: scan.skipped,
    files: scan.entries.map((f) => ({
      name: path.relative(scan.root, f.path),
      size: f.size,
    })),
  };
});
route("temp-clean", async (id, selected) => {
  if (!preview || preview.id !== id || !Array.isArray(selected))
    throw new Error("파일을 다시 검사해 주세요.");
  const entries = [...new Set(selected)]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < preview.entries.length)
    .map((i) => preview.entries[i]);
  preview = null;
  return run("clean", { input: entries });
});
route("app-list", async () => {
  windows = await run("apps", { args: [String(process.pid)] });
  return windows;
});
route("app-close", async (keys) => {
  if (!windows || !Array.isArray(keys))
    throw new Error("앱 목록을 다시 확인해 주세요.");
  const selected = windows.filter((w) => keys.includes(w.pid + "/" + w.born));
  windows = null;
  return run("close", { args: [String(process.pid)], input: selected });
});
let startupItems = new Map();
async function readStartup() {
  const listing = await run("startup");
  startupItems = new Map(listing.items.map((item) => [item.id, item]));
  return listing;
}
route("startup", readStartup);
route("startup-change", async (id, enabled) => {
  if (typeof enabled !== "boolean" || !startupItems.get(id)?.canChange)
    throw new Error("변경할 시작 앱을 다시 선택해 주세요.");
  const { cancelled } = await run("startup-change", {
    args: [id, enabled ? "on" : "off"],
  });
  const listing = await readStartup();
  if (!cancelled && startupItems.get(id)?.enabled !== enabled)
    throw new Error(
      "설정이 변경되었거나 항목이 사라졌습니다. 목록을 다시 확인해 주세요.",
    );
  return { ...listing, cancelled };
});
route("worksets", () => store().read());
route("dev-list", async () => {
  devSnapshot = null;
  const rows = await run("dev-list", { args: [String(process.pid)] });
  devSnapshot = { id: randomUUID(), rows };
  return devSnapshot;
});
function snapshot(id) {
  if (!devSnapshot || devSnapshot.id !== id)
    throw new Error("실행 중인 항목을 다시 조회해 주세요.");
  return devSnapshot.rows;
}
route("workset-save", (id, name, keys, token) =>
  store().save(id, name, keys, snapshot(token)),
);
route("workset-delete", (id) => store().remove(id));
route("workset-close", async (id, token, selected, forceServers) => {
  const set = (await store().read()).find((s) => s.id === id);
  if (!set || !Array.isArray(selected))
    throw new Error("프로젝트를 다시 선택해 주세요.");
  const keys = new Set(set.items.map((a) => a.key));
  const items = snapshot(token).filter(
    (a) => keys.has(a.key) && selected.includes(a.pid + "/" + a.born),
  );
  devSnapshot = null;
  return run("dev-close", {
    args: [String(process.pid)],
    input: { items, forceServers: forceServers === true },
  });
});
route(
  "focus-start",
  () =>
    new Promise((resolve, reject) => {
      if (focus) return reject(new Error("집중 모드가 실행 중입니다."));
      const child = launch("focus");
      focus = child;
      let started = false;
      child.stderr.resume();
      child.stdin.on("error", () => {});
      const lines = readline.createInterface({ input: child.stdout });
      lines.on("line", (line) => {
        try {
          const row = JSON.parse(line);
          if (row.kind === "started") {
            started = true;
            resolve(row);
          }
          if (row.kind === "ended") send("focus-ended", row);
        } catch {
          child.stdin.end();
        }
      });
      child.on("error", reject);
      child.on("close", (code) => {
        focus = null;
        if (!started) reject(new Error("집중 모드를 시작할 수 없습니다."));
        if (code !== 0) send("focus-ended", { failures: ["error"] });
      });
    }),
);
route("focus-stop", () => {
  focus?.stdin.end();
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler(
      (_web, _permission, cb) => cb(false),
    );
    win = new BrowserWindow({
      width: 1150,
      height: 850,
      minWidth: 780,
      minHeight: 640,
      backgroundColor: "#f5f6ef",
      title: "PC빨라GYM",
      show: false,
      icon: path.join(__dirname, "ui/icon.png"),
      webPreferences: {
        preload: path.join(__dirname, "preload.js"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        devTools: !app.isPackaged,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.once("ready-to-show", () => win.show());
    win.loadFile(page);
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    focus?.stdin.end();
  });
}
