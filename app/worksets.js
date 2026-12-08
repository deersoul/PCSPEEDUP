const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

class Worksets {
  constructor(file) {
    this.file = file;
  }
  async read() {
    try {
      const data = JSON.parse(await fs.readFile(this.file, "utf8"));
      if (
        !Array.isArray(data) ||
        data.some((s) => typeof s.id !== "string" || !Array.isArray(s.items))
      )
        throw new Error("작업 세트 파일을 읽을 수 없습니다.");
      return data;
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  }
  async write(data) {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = this.file + "." + randomUUID() + ".tmp";
    try {
      await fs.writeFile(tmp, JSON.stringify(data), { flag: "wx" });
      await fs.rename(tmp, this.file);
    } finally {
      await fs.rm(tmp, { force: true });
    }
  }
  async save(id, name, keys, candidates) {
    name = typeof name === "string" ? name.trim() : "";
    if (!name || name.length > 80 || !Array.isArray(keys))
      throw new Error("프로젝트 이름과 등록할 항목을 확인해 주세요.");
    const sets = await this.read();
    const prior = sets.find((s) => s.id === id);
    if (id && !prior) throw new Error("선택한 프로젝트가 없습니다.");
    if (
      sets.some(
        (s) => s.id !== id && s.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw new Error("같은 이름의 프로젝트가 있습니다.");
    const choices = new Map(
      [...(prior?.items || []), ...candidates].map((a) => [a.key, a]),
    );
    const items = [...new Set(keys)].map((key) => {
      const a = choices.get(key);
      if (!a) throw new Error("등록할 항목을 다시 확인해 주세요.");
      return {
        key,
        name: a.name,
        hint: a.hint,
        kind: a.kind,
        sessionOnly: a.sessionOnly,
      };
    });
    if (!items.length) throw new Error("한 개 이상 선택해 주세요.");
    const saved = { id: id || randomUUID(), name, items };
    await this.write([...sets.filter((s) => s.id !== id), saved]);
    return saved.id;
  }
  async remove(id) {
    await this.write((await this.read()).filter((s) => s.id !== id));
  }
}
module.exports = { Worksets };
