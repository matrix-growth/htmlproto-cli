#!/usr/bin/env node
/**
 * htmlproto — 把本地 HTML 原型发布到 HTMLProto 的命令行工具。
 *
 * 设计给人和 AI Agent 一起用：
 * - 所有命令都支持 --json，Agent 可直接解析输出；
 * - 失败时退出码非 0，并在 stderr 给出可执行的修复提示。
 */
import process from 'node:process';
import { Api } from '../src/api.js';
import { CliError, clearConfig, configPath, readConfig, resolveAuth, writeConfig } from '../src/config.js';
import { collectDirectory, collectFile, formatBytes } from '../src/files.js';

const VERSION = '1.0.0';

const HELP = `htmlproto ${VERSION} — 把本地 HTML 原型发布到 HTMLProto

用法:
  htmlproto <命令> [参数] [选项]

命令:
  login --token <token>        保存 API Token（也可设置环境变量 HTMLPROTO_TOKEN）
  logout                       清除本地保存的 Token
  whoami                       查看当前登录账户
  publish <目录|文件>          发布新原型（可 --title / --password / --update <站点ID>）
  update <站点ID> <目录|文件>  覆盖已有原型的文件（自动生成新版本）
  list                         列出我的原型
  info <站点ID>                查看原型详情与文件
  rename <站点ID> <新名称>     修改原型名称
  access <站点ID> public|password  设置访问方式（password 需 --password）
  versions <站点ID>            列出版本
  restore <站点ID> <版本号>    切换到指定版本（V1 / 1 均可）
  community <站点ID> publish|unpublish  发布/取消发布到产品社区
  delete <站点ID>              删除原型（不可撤销）

通用选项:
  --json                       输出 JSON（供 Agent 解析）
  --base <url>                 指定站点地址（默认 https://htmlproto.com）
  --token <token>              本次调用使用的 Token（不写入配置）
  -h, --help                   显示帮助
  -v, --version                显示版本

示例:
  htmlproto login --token hpt_xxx
  htmlproto publish ./dist --title "登录页原型"
  htmlproto update sAb3xY9z ./dist
  htmlproto versions sAb3xY9z
  htmlproto restore sAb3xY9z 1
  htmlproto community sAb3xY9z publish --summary "登录页设计稿"
`;

/** 极简参数解析：支持 --key value、--key=value、布尔开关与位置参数。 */
function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq > 0) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else if (arg === '-h') {
      flags.help = true;
    } else if (arg === '-v') {
      flags.version = true;
    } else {
      positional.push(arg);
    }
  }
  return { flags, positional };
}

function out(flags, data, humanLines) {
  if (flags.json) {
    process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  } else if (humanLines) {
    process.stdout.write(`${humanLines.join('\n')}\n`);
  }
}

/** 需要登录的命令统一校验，缺失 Token 时给出明确指引。 */
function requireAuth(flags) {
  const auth = resolveAuth(flags);
  if (!auth.token) {
    throw new CliError('未登录', {
      status: 401,
      hint: '先运行 `htmlproto login --token <token>`，或设置环境变量 HTMLPROTO_TOKEN。\n'
        + 'Token 可在网站「个人中心 → API Token」中生成。',
    });
  }
  return { auth, api: new Api(auth) };
}

/**
 * 站点 ID 或短链都能用：支持传 id、完整 API 地址，或原型短链（/p/<slug>/）。
 * 短链里是 slug 不是 id，需要反查站点列表换成 id。
 */
async function normalizeSiteId(api, input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) {
    const apiMatch = raw.match(/\/api\/sites\/([A-Za-z0-9_-]{6,32})/);
    if (apiMatch) return apiMatch[1];
    const slugMatch = raw.match(/\/(?:p|s)\/([A-Za-z0-9_-]{6,32})/);
    if (slugMatch) {
      // slug → id：短链里的 slug 与站点 id 不同，必须反查。
      const { sites } = await api.listSites();
      const found = sites.find((s) => s.slug === slugMatch[1]);
      if (!found) {
        throw new CliError(`找不到该短链对应的原型：${raw}`, {
          hint: '确认该原型属于当前登录账户，可用 `htmlproto list` 查看自己的原型',
        });
      }
      return found.id;
    }
  }
  return raw;
}

/** 版本号既接受 "V3" / "3"，也接受版本 id。 */
async function resolveVersion(api, siteId, ref) {
  const { versions } = await api.versions(siteId);
  const want = String(ref || '').trim().replace(/^v/i, '');
  const bySeq = versions.find((v) => String(v.seq) === want);
  if (bySeq) return bySeq;
  const byId = versions.find((v) => v.id === ref);
  if (byId) return byId;
  const byLabel = versions.find((v) => v.label === ref);
  if (byLabel) return byLabel;
  throw new CliError(`找不到版本：${ref}`, {
    hint: `可用版本：${versions.map((v) => `V${v.seq}`).join(', ') || '（无）'}`,
  });
}

async function collectSource(target, flags) {
  const entry = typeof flags.entry === 'string' ? flags.entry : undefined;
  const stat = await import('node:fs/promises').then((m) => m.stat(target).catch(() => null));
  if (!stat) throw new CliError(`路径不存在：${target}`);
  return stat.isDirectory() ? collectDirectory(target, { entry }) : collectFile(target);
}

const commands = {
  async login(flags) {
    const token = typeof flags.token === 'string' ? flags.token.trim() : '';
    if (!token) {
      throw new CliError('缺少 Token', { hint: '用法：htmlproto login --token hpt_xxx' });
    }
    const auth = resolveAuth(flags);
    // 先验证 Token 有效再落盘，避免保存坏值。
    const api = new Api({ base: auth.base, token });
    const me = await api.me();
    writeConfig({ token, base: auth.base });
    out(flags, { ok: true, account: me.account, base: auth.base, config: configPath() }, [
      `已登录：${me.account?.email || '(未知账户)'}`,
      `站点：${auth.base}`,
      `配置：${configPath()}`,
    ]);
  },

  async logout(flags) {
    clearConfig();
    out(flags, { ok: true }, ['已清除本地 Token']);
  },

  async whoami(flags) {
    const { api, auth } = requireAuth(flags);
    const me = await api.me();
    out(flags, { base: auth.base, account: me.account, siteCount: me.siteCount, limits: me.limits }, [
      `账户：${me.account?.email || '(匿名)'}`,
      `站点：${auth.base}`,
      `原型数：${me.siteCount}`,
      `上传上限：单文件 ${me.limits?.maxFileMB}MB / 单次 ${me.limits?.maxTotalMB}MB / 最多 ${me.limits?.maxFiles} 个文件`,
    ]);
  },

  async publish(flags, positional) {
    const { api } = requireAuth(flags);
    const target = positional[0];
    if (!target) throw new CliError('缺少要发布的目录或文件', { hint: '用法：htmlproto publish ./dist --title "名称"' });
    const collected = await collectSource(target, flags);
    const visibility = flags.password ? 'password' : 'public';
    const result = await api.upload({
      files: collected.files,
      title: typeof flags.title === 'string' ? flags.title : undefined,
      visibility,
      password: typeof flags.password === 'string' ? flags.password : undefined,
    });
    const site = result.site;
    out(flags, { site, fileCount: collected.count, totalBytes: collected.totalBytes }, [
      `已发布：${site.title}`,
      `短链：${site.url}`,
      `站点 ID：${site.id}`,
      `文件：${collected.count} 个 · ${formatBytes(collected.totalBytes)}`,
      `访问：${site.visibility === 'password' ? '密码访问' : '公开'}`,
      `后续更新：htmlproto update ${site.id} <目录>`,
    ]);
  },

  async update(flags, positional) {
    const { api } = requireAuth(flags);
    const siteId = await normalizeSiteId(api, positional[0]);
    const target = positional[1];
    if (!siteId || !target) {
      throw new CliError('缺少参数', { hint: '用法：htmlproto update <站点ID> <目录|文件>' });
    }
    const collected = await collectSource(target, flags);
    const result = await api.replace(siteId, {
      files: collected.files,
      title: typeof flags.title === 'string' ? flags.title : undefined,
    });
    const site = result.site;
    out(flags, { site, fileCount: collected.count, totalBytes: collected.totalBytes }, [
      `已更新：${site.title}`,
      `短链（不变）：${site.url}`,
      `文件：${collected.count} 个 · ${formatBytes(collected.totalBytes)}`,
      `版本：共 ${site.versionCount} 个，可用 \`htmlproto versions ${site.id}\` 查看`,
    ]);
  },

  async list(flags) {
    const { api } = requireAuth(flags);
    const { sites } = await api.listSites();
    out(flags, { sites }, sites.length
      ? sites.map((s) => `${s.id}  ${s.title}  ${s.url}  ${s.fileCount}文件  ${s.versionCount || 0}版本${s.community?.published ? '  [社区]' : ''}`)
      : ['还没有原型，用 `htmlproto publish ./dist` 发布第一个']);
  },

  async info(flags, positional) {
    const { api } = requireAuth(flags);
    const siteId = await normalizeSiteId(api, positional[0]);
    if (!siteId) throw new CliError('缺少站点 ID', { hint: '用法：htmlproto info <站点ID>' });
    const { site, files } = await api.getSite(siteId);
    out(flags, { site, files }, [
      `名称：${site.title}`,
      `短链：${site.url}`,
      `访问：${site.visibility === 'password' ? '密码访问' : '公开'}`,
      `浏览：${site.views}`,
      `版本：${site.versionCount || 0}`,
      `文件（${files.length}）：`,
      ...files.slice(0, 20).map((f) => `  ${f.path}  ${formatBytes(f.size)}`),
      ...(files.length > 20 ? [`  … 还有 ${files.length - 20} 个`] : []),
    ]);
  },

  async rename(flags, positional) {
    const { api } = requireAuth(flags);
    const siteId = await normalizeSiteId(api, positional[0]);
    const title = positional[1];
    if (!siteId || !title) throw new CliError('缺少参数', { hint: '用法：htmlproto rename <站点ID> "新名称"' });
    const { site } = await api.patch(siteId, { title });
    out(flags, { site }, [`已改名：${site.title}`, `短链（不变）：${site.url}`]);
  },

  async access(flags, positional) {
    const { api } = requireAuth(flags);
    const siteId = await normalizeSiteId(api, positional[0]);
    const mode = String(positional[1] || '').toLowerCase();
    if (!siteId || !['public', 'password'].includes(mode)) {
      throw new CliError('参数错误', { hint: '用法：htmlproto access <站点ID> public | password --password <密码>' });
    }
    const patch = { visibility: mode };
    if (mode === 'password') {
      const pwd = typeof flags.password === 'string' ? flags.password : '';
      if (!pwd) throw new CliError('密码访问需要提供密码', { hint: '加上 --password <密码>' });
      patch.password = pwd;
    }
    const { site } = await api.patch(siteId, patch);
    out(flags, { site }, [
      `访问方式已改为：${site.visibility === 'password' ? '密码访问' : '公开'}`,
      `短链（不变）：${site.url}`,
    ]);
  },

  async versions(flags, positional) {
    const { api } = requireAuth(flags);
    const siteId = await normalizeSiteId(api, positional[0]);
    if (!siteId) throw new CliError('缺少站点 ID', { hint: '用法：htmlproto versions <站点ID>' });
    const { versions, maxVersions } = await api.versions(siteId);
    out(flags, { versions, maxVersions }, versions.length
      ? versions.map((v) => `V${v.seq}  ${v.label}  ${v.fileCount}文件 ${formatBytes(v.totalBytes)}  ${new Date(v.createdAt).toLocaleString()}${v.isCurrent ? '  ← 当前' : ''}`)
      : ['暂无版本']);
  },

  async restore(flags, positional) {
    const { api } = requireAuth(flags);
    const siteId = await normalizeSiteId(api, positional[0]);
    const ref = positional[1];
    if (!siteId || !ref) throw new CliError('缺少参数', { hint: '用法：htmlproto restore <站点ID> <版本号，如 1 或 V1>' });
    const version = await resolveVersion(api, siteId, ref);
    const result = await api.restore(siteId, version.id);
    if (result.unchanged) {
      out(flags, { site: result.site, version, unchanged: true }, [`V${version.seq} 已经是当前版本`]);
      return;
    }
    out(flags, { site: result.site, version }, [
      `已切换到 V${version.seq}（${version.label}）`,
      `短链（不变）：${result.site.url}`,
    ]);
  },

  async community(flags, positional) {
    const { api } = requireAuth(flags);
    const siteId = await normalizeSiteId(api, positional[0]);
    const action = String(positional[1] || '').toLowerCase();
    if (!siteId || !['publish', 'unpublish'].includes(action)) {
      throw new CliError('参数错误', { hint: '用法：htmlproto community <站点ID> publish|unpublish [--summary "简介"]' });
    }
    const publish = action === 'publish';
    try {
      const { site } = await api.community(siteId, {
        publish,
        summary: typeof flags.summary === 'string' ? flags.summary : '',
      });
      out(flags, { site }, [
        publish ? '已发布到产品社区（预览图由服务端自动生成）' : '已从产品社区下架',
        `短链：${site.url}`,
      ]);
    } catch (err) {
      // 服务端会自动生成预览图；若仍报截图相关错误，多半是服务端未装 Chromium
      // 或原型渲染失败，给出可执行的排查方向而不是让用户去网页点一次。
      if (err instanceof CliError && /截图|缩略图|预览图/.test(err.message)) {
        throw new CliError(err.message, {
          status: err.status,
          hint: '服务端会在发布时自动渲染原型并生成预览图。若失败，请确认：\n'
            + '1) 原型 visibility 为 public（密码访问的原型不能发布社区）；\n'
            + '2) 原型入口 HTML 能正常渲染；\n'
            + '3) 稍后重试（服务端截图约需 3 秒）。',
        });
      }
      throw err;
    }
  },

  async delete(flags, positional) {
    const { api } = requireAuth(flags);
    const siteId = await normalizeSiteId(api, positional[0]);
    if (!siteId) throw new CliError('缺少站点 ID', { hint: '用法：htmlproto delete <站点ID> --yes' });
    // 删除不可撤销：必须显式 --yes。--json 只是输出格式，不能当作确认，
    // 否则 Agent 批量任务会静默删掉用户的原型。
    if (!flags.yes) {
      throw new CliError('删除不可撤销，需要显式确认', {
        hint: '确认删除请加 --yes。执行前请先向用户确认目标原型。',
      });
    }
    await api.deleteSite(siteId);
    out(flags, { ok: true, id: siteId }, [`已删除：${siteId}`]);
  },
};

async function main() {
  const argv = process.argv.slice(2);
  const { flags, positional } = parseArgs(argv);

  if (flags.version) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  const command = positional.shift();
  if (!command || flags.help || command === 'help') {
    process.stdout.write(HELP);
    return;
  }
  const handler = commands[command];
  if (!handler) {
    throw new CliError(`未知命令：${command}`, { hint: '运行 `htmlproto --help` 查看可用命令' });
  }
  await handler(flags, positional);
}

main().catch((err) => {
  const isCli = err instanceof CliError;
  const payload = {
    ok: false,
    error: err.message,
    ...(isCli && err.status ? { status: err.status } : {}),
    ...(isCli && err.hint ? { hint: err.hint } : {}),
  };
  // --json 时也把错误以 JSON 输出到 stdout，方便 Agent 统一解析。
  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stderr.write(`错误：${err.message}\n`);
    if (isCli && err.hint) process.stderr.write(`提示：${err.hint}\n`);
  }
  process.exitCode = 1;
});
