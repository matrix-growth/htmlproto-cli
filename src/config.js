/**
 * 配置与凭据存储。
 * Token 保存在用户主目录 ~/.htmlproto/config.json（权限 600），
 * 也可用环境变量 HTMLPROTO_TOKEN 覆盖（适合 CI / Agent 一次性注入）。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_BASE = 'https://htmlproto.com';

export function configDir() {
  return process.env.HTMLPROTO_CONFIG_DIR
    ? path.resolve(process.env.HTMLPROTO_CONFIG_DIR)
    : path.join(os.homedir(), '.htmlproto');
}

export function configPath() {
  return path.join(configDir(), 'config.json');
}

export function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    return {};
  }
}

export function writeConfig(patch) {
  const next = { ...readConfig(), ...patch };
  fs.mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  fs.writeFileSync(configPath(), `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  return next;
}

export function clearConfig() {
  try {
    fs.rmSync(configPath(), { force: true });
  } catch {
    /* 已经不存在 */
  }
}

/** 解析生效的站点地址与 Token，优先级：命令行 > 环境变量 > 配置文件 > 默认。 */
export function resolveAuth(flags = {}) {
  const cfg = readConfig();
  const base = String(
    flags.base || process.env.HTMLPROTO_BASE || cfg.base || DEFAULT_BASE,
  ).replace(/\/+$/, '');
  const token = flags.token || process.env.HTMLPROTO_TOKEN || cfg.token || '';
  return { base, token };
}

/** 统一错误类型，便于上层给出可操作的提示。 */
export class CliError extends Error {
  constructor(message, { status = 0, hint = '' } = {}) {
    super(message);
    this.name = 'CliError';
    this.status = status;
    this.hint = hint;
  }
}
