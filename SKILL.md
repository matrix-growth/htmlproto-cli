---
name: htmlproto
description: 把本地 HTML 原型发布到 HTMLProto 并管理版本、社区、名称与访问密码。当用户说「把这个原型发到网上」「发布到 HTMLProto」「给个可分享链接」「切换原型版本」「把原型发布到社区」「给原型加访问密码」「改原型名称」时使用。
---

# HTMLProto 发布技能

通过 `htmlproto` CLI 把本地 HTML 原型发布成可分享的短链，并管理版本与访问控制。

## 安装方式（先读，否则命令会 127）

CLI 默认**不会**作为全局命令安装。直接敲 `htmlproto` 报 `command not found: htmlproto`（退出码 127）是**正常的**——先用下面任一方式：

```bash
# 方式 A：免安装，每次用 npx 调用（推荐，无需改动环境）
npx github:matrix-growth/htmlproto-cli --help

# 方式 B：全局安装一次，之后可直接用 htmlproto 短命令
npm install -g github:matrix-growth/htmlproto-cli
```

**本技能后续所有命令示例都写作 `htmlproto`。** 若你用的是方式 A（未全局安装），把示例里的 `htmlproto` 替换为 `npx github:matrix-growth/htmlproto-cli` 再执行。例如：

```bash
npx github:matrix-growth/htmlproto-cli whoami --json
```

需要 Node.js 18+。

## 何时使用

- 用户要把本地文件夹/HTML 页面发布成可分享链接
- 用户要更新已发布原型的内容（自动生成新版本）
- 用户要查看/切换原型的历史版本
- 用户要把原型发布到产品社区
- 用户要改原型名称，或加/去掉访问密码

## 前置：登录

CLI 需要 API Token。**先检查是否已登录**，不要盲目让用户去生成：

```bash
htmlproto whoami
```

- 成功 → 已登录，继续。
- 报「未登录」→ 请用户在网站生成 Token 后运行：

```bash
htmlproto login --token hpt_xxxxxxxx
```

Token 获取位置：网站 → 个人中心 → API Token → 生成（明文只显示一次）。

> 无人值守场景（CI / 一次性任务）可改用环境变量：`HTMLPROTO_TOKEN=hpt_xxx htmlproto publish ./dist`

## 核心流程：发布新原型

```bash
htmlproto publish <目录或文件> --title "原型名称"
```

- 传**目录**时会递归收集（自动跳过 `node_modules`、`.git`、隐藏文件等）
- 目录里必须至少有一个 `.html` / `.htm` / `.mhtml` / `.md`
- 成功后输出短链与**站点 ID**——后续所有操作都用这个 ID，务必记住

常用选项：
- `--title "名称"` 指定名称（默认取入口文件名）
- `--password "密码"` 发布为密码访问
- `--json` 输出 JSON（**Agent 优先用这个**，便于解析）

示例：

```bash
htmlproto publish ./dist --title "登录页原型" --json
```

## 更新已有原型（生成新版本）

```bash
htmlproto update <站点ID> <目录或文件>
```

短链不变，旧版本自动保留。每次更新都会生成一个新版本。

## 版本管理

```bash
htmlproto versions <站点ID>              # 列出版本，末尾标 ← 当前
htmlproto restore <站点ID> 2             # 切换到 V2（也接受 V2 / 版本ID）
```

## 其他操作

```bash
htmlproto list                                        # 列出我的原型
htmlproto info <站点ID>                               # 详情与文件清单
htmlproto rename <站点ID> "新名称"                     # 改名称
htmlproto access <站点ID> public                      # 改为公开
htmlproto access <站点ID> password --password "abc"   # 改为密码访问
htmlproto community <站点ID> publish --summary "简介"  # 发布到社区
htmlproto community <站点ID> unpublish                # 从社区下架
htmlproto delete <站点ID> --yes                       # 删除（不可撤销）
```

## 重要约束

1. **社区预览图自动生成的**：`community <站点ID> publish` 时服务端会用无头浏览器渲染原型并生成 WebP 预览图（约 3 秒），无需先去网页控制台截图。前提是原型为 `public`（密码访问不能发布社区）且入口 HTML 能正常渲染。
2. **删除不可撤销**：`delete` 必须显式加 `--yes`（`--json` 不算确认）。执行前务必向用户确认目标原型。
3. **上传限额**：单文件 12MB、单次总量 25MB、最多 200 个文件（会员更高）。超限会报 413，提示用户压缩资源。
4. **站点 ID 也能从 URL 提取**：命令里可直接粘贴原型短链或 API 地址，CLI 会自动识别。

## 输出约定（Agent 必读）

- 所有命令加 `--json` 输出结构化结果；**失败时退出码为 1**，且错误也是 JSON（含 `error` 与可执行的 `hint` 字段）
- 成功发布后，务必把**短链**和**站点 ID** 告诉用户
- 遇到 401 → Token 失效，提示用户重新 `login`；403 → 权限不符（Token 属于别的账户）

## 典型场景

**用户：「把这个文件夹发出去给我个链接」**
```bash
htmlproto publish ./文件夹 --title "页面名称" --json
```
→ 告知短链与站点 ID。

**用户：「改完新版了，更新一下」**
```bash
htmlproto update <站点ID> ./文件夹 --json
```
→ 告知短链不变、已生成新版本。

**用户：「回退到上一个版本」**
```bash
htmlproto versions <站点ID> --json   # 先看有哪些版本
htmlproto restore <站点ID> <版本号> --json
```

**用户：「加个访问密码」**
```bash
htmlproto access <站点ID> password --password "用户指定的密码" --json
```

## 故障排查

| 现象 | 原因与处理 |
|---|---|
| `command not found: htmlproto`（退出码 127） | CLI 未全局安装。改用 `npx github:matrix-growth/htmlproto-cli <命令>`，或按「安装方式」全局安装一次 |
| `未登录` | 运行 `htmlproto login --token <token>` |
| `API Token 无效或已吊销`（401） | Token 失效，回网站重新生成 |
| `无权管理该原型`（403） | Token 属于其他账户，换正确账户的 Token |
| `自动生成预览图失败`（500） | 确认原型为 public、入口 HTML 可渲染，稍后重试（服务端截图约 3 秒） |
| `文件数量超过上限` | 删减资源，或只上传构建产物目录 |
| `单个文件超过 12MB`（413） | 压缩图片/字体，或升级会员 |

## 安装

见开头「安装方式」。免安装用 `npx github:matrix-growth/htmlproto-cli <命令>`；需要短命令则 `npm install -g github:matrix-growth/htmlproto-cli`（Node.js 18+）。
