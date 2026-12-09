import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const SKIP = new Set(['node_modules', '.git', '.venv', 'venv', 'dist', 'build', 'AppData', '$RECYCLE.BIN']);

function project(directory) {
  const key = process.platform === 'win32' ? directory.toLowerCase() : directory;
  return {
    id: `local-${createHash('sha256').update(key).digest('hex').slice(0, 20)}`,
    name: path.basename(directory) || directory, roots: [{ path: directory }],
  };
}

export class WorkspaceStore {
  constructor({ userData, defaultCwd, searchRoots = [] }) {
    this.file = path.join(userData, 'pocket-workspaces.json');
    this.defaultCwd = defaultCwd;
    this.searchRoots = [...new Set([path.dirname(defaultCwd), ...searchRoots])];
    this.projects = [];
    this.queue = Promise.resolve();
    this.ready = this.load();
  }

  async load() {
    let recent = [];
    try { recent = JSON.parse(await fs.readFile(this.file, 'utf8')).paths; } catch {}
    for (const directory of [...(Array.isArray(recent) ? recent.slice(0, 24) : []), this.defaultCwd]) {
      try {
        if (typeof directory !== 'string' || !path.isAbsolute(directory)) continue;
        const resolved = await fs.realpath(directory);
        if (!(await fs.stat(resolved)).isDirectory()) continue;
        const item = project(resolved);
        if (!this.projects.some((existing) => existing.id === item.id)) this.projects.push(item);
      } catch {}
    }
  }

  async use(directory) {
    await this.ready;
    if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw new Error('请选择本地项目文件夹');
    const resolved = await fs.realpath(directory);
    if (!(await fs.stat(resolved)).isDirectory()) throw new Error('此路径不是文件夹');
    const item = project(resolved);
    const save = async () => {
      const next = [item, ...this.projects.filter((existing) => existing.id !== item.id)].slice(0, 24);
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const temporary = `${this.file}.tmp`;
      await fs.writeFile(temporary, JSON.stringify({ paths: next.map((entry) => entry.roots[0].path) }), { mode: 0o600 });
      await fs.rename(temporary, this.file);
      this.projects = next;
      return item;
    };
    const pending = this.queue.then(save, save);
    this.queue = pending.catch(() => {});
    return pending;
  }

  async search(query) {
    await this.ready;
    if (typeof query !== 'string' || query.length > 120) throw new Error('文件夹搜索条件过长');
    const needle = query.trim().toLowerCase();
    if (!needle) return this.projects;
    const found = new Map();
    const match = (directory) => {
      if (!directory.toLowerCase().includes(needle)) return;
      const item = project(directory);
      found.set(item.id, item);
    };
    for (const item of this.projects) match(item.roots[0].path);
    const directories = [...new Set([...this.projects.map((item) => path.dirname(item.roots[0].path)), ...this.searchRoots])].map((directory) => ({ directory, depth: 0 }));
    const visited = new Set();
    const deadline = Date.now() + 650;
    while (directories.length && visited.size < 1200 && found.size < 30 && Date.now() < deadline) {
      const { directory, depth } = directories.shift();
      let canonical;
      try { canonical = await fs.realpath(directory); } catch { continue; }
      const visitKey = process.platform === 'win32' ? canonical.toLowerCase() : canonical;
      if (visited.has(visitKey)) continue;
      visited.add(visitKey);
      let entries;
      try { entries = await fs.readdir(canonical, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.isSymbolicLink() || entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
        const child = path.join(canonical, entry.name);
        match(child);
        if (depth < 1) directories.push({ directory: child, depth: depth + 1 });
        if (found.size >= 30) break;
      }
    }
    return [...found.values()].slice(0, 30);
  }
}
