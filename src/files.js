/**
 * 把本地目录收集成上传所需的 { path, data(base64) } 数组。
 * 规则与网站前端保持一致，避免 CLI 上传被拒。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { CliError } from './config.js';

/** 与服务端 sanitizePath 一致的允许扩展名。 */
const ALLOWED_EXT = new Set([
  '.html', '.htm', '.mhtml', '.mht', '.css', '.js', '.mjs', '.json', '.map', '.txt', '.md', '.csv', '.xml',
  '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.ico', '.bmp',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp4', '.webm', '.mp3', '.wav', '.ogg',
  '.pdf', '.wasm',
]);

/** 永远跳过的目录，避免把依赖/构建缓存整包上传。 */
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', '.idea', '.vscode', '.DS_Store',
  '__pycache__', '.next', '.nuxt', '.cache', 'dist-ssr', 'coverage', '.turbo',
]);

/** 跳过的系统/临时文件。 */
const SKIP_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

export const MAX_FILES = 200;

function isAllowed(relPath) {
  const base = relPath.split('/').pop() || '';
  if (base.startsWith('.')) return false;
  if (SKIP_FILES.has(base)) return false;
  return ALLOWED_EXT.has(path.extname(base).toLowerCase());
}

async function walk(root, dir, out) {
  const items = await fs.readdir(dir, { withFileTypes: true });
  for (const item of items) {
    const abs = path.join(dir, item.name);
    if (item.isDirectory()) {
      if (SKIP_DIRS.has(item.name) || item.name.startsWith('.')) continue;
      await walk(root, abs, out);
    } else if (item.isFile()) {
      const rel = path.relative(root, abs).split(path.sep).join('/');
      if (!isAllowed(rel)) continue;
      out.push({ abs, rel });
    }
  }
}

/**
 * 收集目录内容。
 * @returns {Promise<{files: {path: string, data: string}[], skipped: string[], totalBytes: number}>}
 */
export async function collectDirectory(dir, { entry } = {}) {
  const root = path.resolve(dir);
  let stat;
  try {
    stat = await fs.stat(root);
  } catch {
    throw new CliError(`目录不存在：${dir}`);
  }
  if (!stat.isDirectory()) {
    throw new CliError(`不是目录：${dir}`, { hint: '请传入包含 index.html 的文件夹' });
  }

  const found = [];
  await walk(root, root, found);

  // 单文件也支持：直接把该文件作为根内容
  if (!found.length) {
    throw new CliError(`目录里没有可托管的文件：${dir}`, {
      hint: '需要至少一个 .html / .htm / .mhtml / .md 文件',
    });
  }

  // 若指定了入口，确保它存在
  if (entry) {
    const has = found.some((f) => f.rel === entry);
    if (!has) throw new CliError(`指定的入口文件不存在：${entry}`);
  }

  // 常见构建产物带一层顶层目录时自动剥掉（与前端 stripSharedRoot 行为一致）
  let files = found;
  const first = found[0].rel.split('/')[0];
  if (found[0].rel.includes('/') && found.every((f) => f.rel.startsWith(`${first}/`))) {
    files = found.map((f) => ({ ...f, rel: f.rel.slice(first.length + 1) }));
  }

  if (files.length > MAX_FILES) {
    throw new CliError(`文件数量 ${files.length} 超过上限 ${MAX_FILES}`, {
      hint: '请删除不需要的资源，或只上传构建产物目录',
    });
  }

  let totalBytes = 0;
  const payload = [];
  for (const file of files) {
    const buf = await fs.readFile(file.abs);
    totalBytes += buf.length;
    payload.push({ path: file.rel, data: buf.toString('base64') });
  }

  return { files: payload, skipped: [], totalBytes, count: payload.length };
}

/** 收集单个文件（作为单页原型上传）。 */
export async function collectFile(filePath) {
  const abs = path.resolve(filePath);
  let stat;
  try {
    stat = await fs.stat(abs);
  } catch {
    throw new CliError(`文件不存在：${filePath}`);
  }
  if (!stat.isFile()) throw new CliError(`不是文件：${filePath}`);
  const base = path.basename(abs);
  if (!isAllowed(base)) {
    throw new CliError(`不支持的文件类型：${base}`, { hint: '需要 .html / .htm / .mhtml / .md 等允许的扩展名' });
  }
  const buf = await fs.readFile(abs);
  return {
    files: [{ path: base, data: buf.toString('base64') }],
    skipped: [],
    totalBytes: buf.length,
    count: 1,
  };
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
