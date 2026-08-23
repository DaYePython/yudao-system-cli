---
name: yudao-admin
description: >
  通过 yudao-cli 管理芋道(yudao)后台系统的菜单/字典/参数基础数据。
  适用：用户要求新建/修改/删除菜单、按钮、字典类型/数据、参数配置，或查询系统
  基础数据结构。触发词：yudao、芋道、菜单、按钮、字典、参数配置、权限标识。
  负例（不要激活）：用户只是问 yudao 源码问题、要改 origin/ 前端代码、操作用户
  /角色/部门/租户（本 skill 不覆盖，直接说明不支持）。
---

# 操作总则（行为纪律）

1. **一律加 `--json`**，解析 envelope（`.ok` / `.error.code` / `.data`），不抓自由文本。失败时 stdout 上有完整 envelope，stderr 只是人类摘要。
2. **任何写操作前先读后写**：`menu tree`/`menu list` 确认现状；创建前先 `--dry-run` 预演。
3. **按 `error.code` 分派处置**（见 troubleshooting.md）：
   - `AUTH_*` → 提示用户重新登录（`yudao auth login -u <用户名> --password-stdin`）
   - `MENU_PARENT_*` → 重新解析父级（先 `menu tree`）
   - `MENU_HAS_CHILDREN` / `DICT_TYPE_HAS_DATA` → 向用户确认后加 `--force`
   - 其余 → 原样转述 message + hint，不要虚构原因
4. **degraded 场景**（`ok=true` 且 `warnings` 非空，如 path 自动纠正）如实告知用户，不虚构数据。
5. **绝不回显 token**：不调用 `--show-token`；`auth status` 只取掩码指纹字段；不读取凭据文件内容进上下文。
6. **优先原子命令**（`menu get <id>` 而非 `menu list` 全量；`dict data list --type X` 而非全量 list）节省上下文。

# 环境与会话

- 环境配置来自项目根 `.env.local`（`VITE_BASE_URL`/`VITE_API_URL`/`VITE_TENANT_ID`），默认 profile=local 指向 `http://localhost:48080/admin-api`。
- 每次会话开头先跑 `yudao auth status --json`：
  - `loggedIn: false` → 请用户提供用户名（admin），密码走 `echo "<密码>" | yudao auth login -u admin --password-stdin --json`（绝不把密码写进命令历史以外的日志）。
  - `expired: true` → 无需处理，CLI 会在下次请求自动刷新；刷新失败会返回 `AUTH_SESSION_EXPIRED`，届时引导重登。
- 完整命令 flags 见 [references/cli-reference.md](references/cli-reference.md)。

# 菜单层级 SOP（核心：先理解层级再动手）

菜单树三型：`dir`(目录) → `menu`(菜单) → `button`(按钮)。**根级 parentId=0**；`--parent` 接受 `id`、`/path`、`name` 或 `0`（根级）。

新建菜单四步：
1. `yudao menu tree --json`（或 `menu list --parent <父级> --json`）确认父级存在且是目录/菜单（**按钮不能作父级**）。
2. 按 type 校验必填：dir 要 `--path`；menu 要 `--path --component --component-name`（建议）；button 只要 `--permission`。
3. `yudao menu create --dry-run --json` 预演 → 检查 envelope 里的 body。
4. 正式创建 → `yudao menu get <新id> --json` 回读验证。

注意：
- path 规则：根级须以 `/` 开头，子级不得以 `/` 开头（CLI 会自动纠正并给 warning）。
- `--parent` 按 name 匹配到多个菜单会报 `MENU_PARENT_AMBIGUOUS`——改用 id。
- 删除含子级的菜单报 `MENU_HAS_CHILDREN`；用户确认后 `--force --yes` 递归删（自底向上）。
- 同名菜单在本系统很常见（如多个"用户管理"），**指定父级时优先用 id**。

# 场景 → 命令序列

| 场景 | 序列 |
|---|---|
| 环境探测/首次使用 | `auth status --json` → 未登录引导 login → `auth whoami --json` 确认权限 |
| 新建目录 | `menu tree --json` → `menu create --type dir --name X --path /x --icon ep:pie-chart --json` |
| 新建菜单（挂目录下） | `menu tree --json` 找父级 → `menu create --type menu --name X --parent <父id> --path x --component mod/x/index --component-name ModX --permission mod:x:list --json` |
| 新建按钮（挂菜单下） | `menu list --parent <菜单id> --json` → `menu create --type button --name X --parent <菜单id> --permission mod:x:create --json` |
| 删除菜单 | `menu get <id> --json` → `menu delete <id> --json` → `MENU_HAS_CHILDREN` 时向用户确认 → `menu delete <id> --force --yes --json` → `menu tree --json` 验证 |
| 新建字典（类型+数据） | `dict type list --json` 查重 → `dict type create --name N --type mod_x --json` → 逐条 `dict data create --type mod_x --label L --value V --color primary --json` → `dict data list --type mod_x --json` 验证 |
| 删除字典类型 | `dict type delete <id|type> --json` → `DICT_TYPE_HAS_DATA` 时确认 → `--force` 连删 |
| 查/改参数 | `config get <key> --json` → `config set <key> <value> --json`（upsert） → 回读验证 |
| 批量建菜单 | NDJSON 文件（每行一个 MenuVO，父级须已存在或用 id）→ `cat f.ndjson \| yudao menu create --from-file - --json`，逐行看 envelope，整体 exit 7 表示部分失败 |

# 安全边界

- token 明文只存在于 0600 凭据文件（`~/.config/yudao-cli/credentials-<profile>.json`）与 HTTP 头。
- 需要验证码/加密交互、文件上传、富文本等场景超出 CLI 能力，改用 Web 管理界面（见 boundaries.md）。
