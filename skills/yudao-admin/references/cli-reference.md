# cli-reference.md — yudao-cli 全命令 flags 总表

> 与 `yudao --help` / `yudao <cmd> --help` 实测输出同步。bin 入口：`node apps/cli/dist/main.js`（或 pnpm link 后直接 `yudao`）。

## 全局 flags（加在任何子命令前）

| flag | 说明 | 默认 |
|---|---|---|
| `--json` | 结构化输出（envelope）；非 TTY 自动开启 | TTY false |
| `--profile <name>` | 环境 profile（决定读 `.env.<name>` 与凭据文件） | `local` |
| `--base-url <url>` | 覆盖后端地址（不含 /admin-api） | env 链 |
| `--api-url <path>` | 覆盖 API 前缀 | `/admin-api` |
| `--tenant-id <id>` | 覆盖租户 id | env 链 |
| `--timeout <ms>` | HTTP 超时 | 15000 |
| `--verbose` | stderr 详细日志 | off |
| `--quiet` | stderr 仅错误 | off |
| `--no-color` | 禁色（尊重 NO_COLOR） | 自动 |
| `--version` | 版本 | — |

## auth

```
yudao auth login [-u <name>] [-p <pwd>] [--password-stdin] [--tenant <name|id>] [--show-token]
yudao auth logout
yudao auth status
yudao auth whoami
```

- login 凭据优先级：flag > `YUDAO_USERNAME`/`YUDAO_PASSWORD` > `.env.<profile>` 的 `VITE_APP_DEFAULT_LOGIN_USERNAME`/`VITE_APP_DEFAULT_LOGIN_PASSWORD` > TTY 交互；非 TTY 无密码直接 exit 4。
- `--show-token` 会暴露 accessToken 明文，仅人工调试用。

## menu

```
yudao menu list [--name <kw>] [--status <enable|disable>] [--type <dir|menu|button>] [--parent <id|path|name>]
yudao menu tree [--type <dir|menu|button>]
yudao menu get <id>
yudao menu create [字段flags] [--from-file <file|->] [--dry-run]
yudao menu update <id> [字段flags] [--from-file <file>] [--dry-run]
yudao menu delete <id> [--force] [--yes]
```

字段 flags（create/update 共用）：`--name` `--type <dir|menu|button>` `--parent <id|/path|name|0>` `--sort` `--path` `--icon` `--component` `--component-name` `--permission` `--status <enable|disable>` `--visible/--no-visible` `--keep-alive/--no-keep-alive` `--always-show/--no-always-show`

- `--parent` 解析顺序：`0`/缺省→根级；纯数字→id；`/`开头→path 精确；其余→name 精确。多命中→exit 2 `MENU_PARENT_AMBIGUOUS`；命中按钮→exit 2 `MENU_PARENT_IS_BUTTON`。
- **注意 path 匹配的是单个菜单自身的 path 字段值**（如 `/system`、`user`），不是全路径链（`/system/user` 不存在时用 `menu tree` 先找 id）。
- create 的 type 条件必填：dir→name+path；menu→name+path+component；button→name+permission。
- `--from-file`：单 JSON 对象=单条；NDJSON=批量（每行 envelope，部分失败 exit 7）。**批量记录里的 `parentId` 只能引用创建前已存在的菜单**（id 数字或 name 字符串）。
- delete 有子级→exit 5 `MENU_HAS_CHILDREN`；`--force --yes` 自底向上递归删。

## dict

```
yudao dict type list [--name <kw>] [--status <s>] [--all] [--page-no N] [--page-size N]
yudao dict type get <id|type>
yudao dict type create --name <n> --type <t> [--status <s>] [--remark <r>] [--dry-run]
yudao dict type update <id|type> [--name] [--status] [--remark]
yudao dict type delete <id|type> [--force]
yudao dict data list [--type <dictType>] [--label <kw>] [--status <s>] [--page-no N] [--page-size N]
yudao dict data get <id>
yudao dict data create --type <t> --label <l> --value <v> [--sort N] [--color <c>] [--css-class <c>] [--status <s>] [--remark <r>] [--dry-run]
yudao dict data update <id> [--label] [--value] [--sort] [--color] [--status] [--remark]
yudao dict data delete <id>
```

- type 命令的位置参数接受数字 id 或 type 字符串（如 `system_user_sex`）。
- `dict data list --type X` 走 page + dictType 过滤（后端 `/dict-data/type` 端点 404，已改道；pageSize>200 自动翻页）。
- `--color` 取值：default|primary|success|warning|danger|info。
- `dict type delete` 有数据→exit 5 `DICT_TYPE_HAS_DATA`；`--force` 连带删数据。

## config

```
yudao config list [--name <kw>] [--key <kw>] [--type <builtin|custom>] [--page-no N] [--page-size N]
yudao config get <key|id>
yudao config set <key> <value> [--name <n>] [--category <c>] [--visible|--no-visible] [--remark <r>]
yudao config delete <id|key> [--force]
```

- `config get <key>`：人类模式输出裸值（供 `$(...)` 嵌套）；`--json` 时 `data` 为 `{key, value}`。
- `config set` 是 upsert：精确匹配 key 存在则 update，否则 create（type=2 自定义）。
- `config delete`：系统内置（type=1）默认拒绝；`--force` 才删。

## 输出 envelope（--json）

```json
{ "ok": true|false, "command": "menu create", "data": …, "warnings": [...], "error": null | {code, severity, message, hint, retryable}, "meta": {version, profile, elapsedMs} }
```

失败 envelope 走 **stdout**（Agent 解析入口），stderr 同步一行人类摘要。退出码：0 成功｜1 内部｜2 用法｜3 配置｜4 认证｜5 上游/业务｜6 转换｜7 批量部分失败。
