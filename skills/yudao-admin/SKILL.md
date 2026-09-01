---
name: yudao-admin
description: >
  通过 yudao-cli 管理芋道(yudao)后台系统的菜单/字典/参数/租户体系（套餐、租户、角色分配、用户分配）。
  适用：用户要求新建/修改/删除菜单、按钮、字典类型/数据、参数配置，或操作租户套餐（给套餐配菜单）、
  开通/管理租户、给租户分配角色或用户、跨租户（visit）操作。触发词：yudao、芋道、菜单、按钮、
  字典、参数配置、权限标识、租户、套餐、租户套餐、开通租户、分配角色、分配菜单、跨租户。
  负例（不要激活）：用户只是问 yudao 源码问题、要改 origin/ 前端代码、部门/岗位管理、数据权限、
  用户密码重置（本 skill 不覆盖，直接说明不支持）。
---

# 运行前提

- 使用已发布 CLI 时，先确认 `yudao` 可执行：`yudao --version`。
- 若命令不存在，安装 npm 包：`npm install --global @yudao-cli/cli`，然后再次运行 `yudao --version`。
- 如果版本与任务要求不符，先更新到目标版本：`npm install --global @yudao-cli/cli@<version>`。
- 源码仓库开发时也可使用 `node apps/cli/dist/main.js`；本文其余命令默认使用已安装的 `yudao` bin。

# 操作总则（行为纪律）

1. **一律加 `--json`**，解析 envelope（`.ok` / `.error.code` / `.data`），不抓自由文本。失败时 stdout 上有完整 envelope，stderr 只是人类摘要。
2. **任何写操作前先读后写**：`menu tree`/`menu list` 确认现状；创建前先 `--dry-run` 预演。
3. **按 `error.code` 分派处置**（见 troubleshooting.md）：
   - `AUTH_*` / `VISIT_TENANT_FORBIDDEN` → 提示用户重新登录或换管理员账号
   - `MENU_PARENT_*` / `MENU_REF_*` → 重新解析引用（先 `menu tree`）
   - `MENU_HAS_CHILDREN` / `DICT_TYPE_HAS_DATA` → 向用户确认后加 `--force`
   - `TENANT_PACKAGE_USED` / `TENANT_IS_SYSTEM` → 按提示迁移/不可操作，不虚构绕过手段
   - 其余 → 原样转述 message + hint，不要虚构原因
4. **degraded 场景**（`ok=true` 且 `warnings` 非空，如 path 自动纠正、`MENU_FILTERED_BY_PACKAGE` 剔除）如实告知用户，不虚构数据。
5. **绝不回显 token**：不调用 `--show-token`；`auth status` 只取掩码指纹字段；不读取凭据文件内容进上下文。
6. **优先原子命令**（`menu get <id>` 而非 `menu list` 全量；`dict data list --type X` 而非全量 list）节省上下文。
7. **跨租户操作前先 `auth status --json` 读 `visitTenantId`**：确认实际作用租户并向用户复述目标租户名；**任何写操作前必须报告"本操作将作用于租户 X"**。注意：`.env` 文件里常驻的 visit 配置会让**所有**命令默认落到 visit 租户（菜单列表也会被套餐过滤）——发现 `visitTenantSource: "file"` 时先向用户确认意图，单次退出用 `--visit-tenant-id 0`。
8. **`tenant package update` 是级联命令**（改套餐菜单会同步到所有绑定租户）：必须先 `--dry-run`，把 `diff`（增删菜单名单）与 `affectedTenants`（受影响租户名单）念给用户确认，再正式执行；执行后在回复中报告"已同步 N 个租户"。
9. **`permission assign-role-menu` 提交后对比 `data.submitted` 与 `data.effective`**：被套餐剔除的菜单（warning `MENU_FILTERED_BY_PACKAGE`）必须如实告知用户，不得声称全部分配成功。

# 环境与会话

- 环境配置来自项目根 `.env.local`（`VITE_BASE_URL`/`VITE_API_URL`/`VITE_TENANT_ID`，可选 `VITE_VISIT_TENANT_ID`），默认 profile=local 指向 `http://localhost:48080/admin-api`。
- 每次会话开头先跑 `yudao auth status --json`：
  - `loggedIn: false` → 请用户提供用户名（admin），密码走 `echo "<密码>" | yudao auth login -u admin --password-stdin --json`（绝不把密码写进命令历史以外的日志）。
  - `expired: true` → 无需处理，CLI 会在下次请求自动刷新；刷新失败会返回 `AUTH_SESSION_EXPIRED`，届时引导重登。
  - `visitTenantId` 非空 → 本会话所有请求都落在该租户视角（见总则 7）。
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

# 租户体系 SOP（先理解级联再动手）

- **套餐**（tenant package）= 一组菜单的集合；**租户**绑定一个套餐，其管理员能看到且只能看到套餐内的菜单。
- **两层级联**（后端行为，CLI 无法绕过）：
  1. 改租户的套餐（`tenant update --package`）→ 该租户 `tenant_admin` 角色菜单重置为新套餐；普通角色取交集（只删不增）。
  2. 改套餐的菜单（`tenant package update --add-menu/--remove-menu`）→ **立即级联同步到所有绑定该套餐的租户**。
- `tenant package update` 的 `--add-menu 目录` = 勾选整棵子树（含子菜单和按钮）并自动补全祖先链；`--remove-menu` 反向收缩。`--menu-ids` 是原样集合专家模式，两者互斥。
- `tenant create` 会**同步创建租户管理员用户与 `tenant_admin` 角色**（菜单=套餐），需要 `--username`/密码；update 不接受改密码。
- **跨租户操作**（给租户 2 建用户/分配角色）：加 `--visit-tenant-id 2`，登录用户须持 `system:tenant:visit` 权限；此时请求（含数据落库）都落到目标租户，但登录会话不变。

# 场景 → 命令序列

| 场景 | 序列 |
|---|---|
| 环境探测/首次使用 | `auth status --json` → 未登录引导 login → `auth whoami --json` 确认权限 → 检查 `visitTenantId` 是否为空 |
| 新建目录 | `menu tree --json` → `menu create --type dir --name X --path /x --icon ep:pie-chart --json` |
| 新建菜单（挂目录下） | `menu tree --json` 找父级 → `menu create --type menu --name X --parent <父id> --path x --component mod/x/index --component-name ModX --permission mod:x:list --json` |
| 新建按钮（挂菜单下） | `menu list --parent <菜单id> --json` → `menu create --type button --name X --parent <菜单id> --permission mod:x:create --json` |
| 删除菜单 | `menu get <id> --json` → `menu delete <id> --json` → `MENU_HAS_CHILDREN` 时向用户确认 → `menu delete <id> --force --yes --json` → `menu tree --json` 验证 |
| 新建字典（类型+数据） | `dict type list --json` 查重 → `dict type create --name N --type mod_x --json` → 逐条 `dict data create --type mod_x --label L --value V --color primary --json` → `dict data list --type mod_x --json` 验证 |
| 删除字典类型 | `dict type delete <id|type> --json` → `DICT_TYPE_HAS_DATA` 时确认 → `--force` 连删 |
| 查/改参数 | `config get <key> --json` → `config set <key> <value> --json`（upsert） → 回读验证 |
| 批量建菜单 | NDJSON 文件（每行一个 MenuVO，父级须已存在或用 id）→ `cat f.ndjson \| yudao menu create --from-file - --json`，逐行看 envelope，整体 exit 7 表示部分失败 |
| **开通新租户（全流程）** | ① `tenant package list --json` 确认套餐（无则先走"新建套餐"） ② `tenant create --name X --package <套餐> --expire-time +1y --account-count 10 --username <u> --password-stdin --json` ③ `tenant get <新id> --json` 回读 ④ 告知用户：后端已自动创建管理员与 tenant_admin 角色 |
| **新建套餐** | ① `menu tree --json` 确认要纳入的菜单 ② `tenant package create --name X --add-menu <ref> --dry-run --json` ③ 正式 create ④ `tenant package get X --json` 验证菜单树 |
| **给套餐加/减菜单（级联到全部绑定租户）** | ① `tenant package update X --add-menu <ref> --dry-run --json`（看 diff + affectedTenants） ② **念给用户确认** ③ 正式 update ④ 报告"已同步 N 个租户" |
| **给租户换套餐** | ① `tenant get <t> --json` 现状 ② `tenant update <t> --package <新> --dry-run --json`（看级联提示） ③ 正式 update（warnings 含 TENANT_PACKAGE_CHANGED，如实转述角色重置语义） ④ `permission list-role-menus <roleId> --visit-tenant-id <t> --json` 抽查验证 |
| **给租户建自定义角色** | ① `auth status --json` 确认 visitTenantId 指向目标租户 ② `role create --name X --code x --visit-tenant-id <tid> --json` ③ `permission assign-role-menu <roleId> --add-menu <ref> --visit-tenant-id <tid> --json`（对比 submitted/effective） ④ `permission assign-user-role` 绑定到用户 |
| **给租户添加用户并分配角色** | ① 确认 visit 目标 ② `user create --username u --nickname n --password-stdin --visit-tenant-id <tid> --json` ③ `permission assign-user-role <新userId> --roles <角色> --visit-tenant-id <tid> --json` ④ `permission list-user-roles <userId> --visit-tenant-id <tid> --json` 验证 |
| **新功能模块发布到多租户** | `menu create` 三级（目录→菜单→按钮）→ `tenant package update <套餐> --add-menu <新目录id> --dry-run --json`（看级联影响）→ 确认后正式执行 → 报告受影响租户（见 recipes.md 一条龙配方） |

# 安全边界

- token 明文只存在于 0600 凭据文件（`~/.config/yudao-cli/credentials-<profile>.json`）与 HTTP 头。
- **跨租户近乎全能**：带 `--visit-tenant-id` 后后端只校验 `system:tenant:visit`，其余功能权限校验被短路——跨租户写操作前必须向用户复述目标租户名（总则 7）。
- 需要验证码/加密交互、文件上传、富文本等场景超出 CLI 能力，改用 Web 管理界面（见 boundaries.md）。
