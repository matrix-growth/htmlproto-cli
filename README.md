# htmlproto-cli

把本地 HTML 原型发布到 [HTMLProto](https://htmlproto.com) 的命令行工具。零依赖，只需 Node.js 18+。

专为**人和 AI Agent 一起使用**设计：所有命令支持 `--json`，失败时给出可执行的修复提示。

## 安装

无需安装，直接用 npx（从 GitHub 拉取）：

```bash
npx github:matrix-growth/htmlproto-cli --help
```

或全局安装（后续调用更快）：

```bash
npm install -g github:matrix-growth/htmlproto-cli
```

## 快速开始

### 1. 获取 API Token

登录 [htmlproto.com](https://htmlproto.com) → 个人中心 → **API Token** → 生成。

> 明文只显示一次，请立即复制保存。

### 2. 登录

```bash
htmlproto login --token hpt_xxxxxxxxxxxx
```

Token 保存在 `~/.htmlproto/config.json`（权限 600）。也可以用环境变量：

```bash
export HTMLPROTO_TOKEN=hpt_xxxxxxxxxxxx
```

### 3. 发布原型

```bash
htmlproto publish ./dist --title "登录页原型"
```

输出：

```
已发布：登录页原型
短链：https://p.htmlproto.com/p/ab3xY9z/
站点 ID：sAb3xY9zQ1
文件：12 个 · 1.24 MB
访问：公开
后续更新：htmlproto update sAb3xY9zQ1 <目录>
```

## 命令一览

| 命令 | 说明 |
|---|---|
| `login --token <token>` | 保存 API Token |
| `logout` | 清除本地 Token |
| `whoami` | 查看当前账户与上传限额 |
| `publish <目录\|文件>` | 发布新原型（`--title` / `--password`） |
| `update <站点ID> <目录\|文件>` | 覆盖文件，自动生成新版本 |
| `list` | 列出我的原型 |
| `info <站点ID>` | 详情与文件清单 |
| `rename <站点ID> <新名称>` | 改名称 |
| `access <站点ID> public\|password` | 设置访问方式（密码需 `--password`） |
| `versions <站点ID>` | 列出版本 |
| `restore <站点ID> <版本号>` | 切换版本（`1` / `V1` / 版本 ID 均可） |
| `community <站点ID> publish\|unpublish` | 发布/下架产品社区 |
| `delete <站点ID> --yes` | 删除原型（不可撤销） |

站点 ID 参数也可以直接粘贴原型短链，CLI 会自动识别。

## 版本管理

每次创建和更新都会保存一个完整版本快照（最多保留 20 个），短链始终不变：

```bash
htmlproto update sAb3xY9zQ1 ./dist      # 生成 V2
htmlproto versions sAb3xY9zQ1           # 查看版本列表
htmlproto restore sAb3xY9zQ1 1          # 切回 V1
```

## 给 AI Agent 用

本仓库自带 [`SKILL.md`](./SKILL.md)，可作为 Agent 技能加载，让 Agent 学会自动发布原型。

**建议 Agent 统一加 `--json`**，输出结构化结果：

```bash
htmlproto publish ./dist --json
```

失败时退出码为 1，错误也是 JSON：

```json
{
  "ok": false,
  "error": "未登录",
  "status": 401,
  "hint": "先运行 `htmlproto login --token <token>`…"
}
```

## 上传规则

- 目录会递归收集，自动跳过 `node_modules`、`.git`、隐藏文件、常见缓存目录
- 必须至少包含一个 `.html` / `.htm` / `.mhtml` / `.md`
- 限额：单文件 12MB、单次总量 25MB、最多 200 个文件（会员更高）
- 允许的扩展名与网站一致（html/css/js/图片/字体/音视频/pdf 等）

## 发布到产品社区

预览图由服务端自动生成，CLI 可一步发布——无需先去网页控制台截图：

```bash
htmlproto community sAb3xY9zQ1 publish --summary "登录页设计稿"
```

服务端会用无头浏览器渲染原型并生成 WebP 预览图（约 3 秒）。前提是原型为公开访问（密码访问的原型不能发布社区），且入口 HTML 能正常渲染。

## 环境变量

| 变量 | 说明 |
|---|---|
| `HTMLPROTO_TOKEN` | API Token（优先于配置文件） |
| `HTMLPROTO_BASE` | 站点地址（默认 `https://htmlproto.com`） |
| `HTMLPROTO_CONFIG_DIR` | 配置目录（默认 `~/.htmlproto`） |

## License

MIT
