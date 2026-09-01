# troubleshooting.md — 按退出码排查

## 命令安装与版本

- `yudao: command not found`：安装 npm 包 `npm install --global @yudao-cli/cli`，然后运行 `yudao --version`；若仍找不到命令，检查 npm global bin 是否在 `PATH` 中。
- 版本不符合要求：运行 `npm install --global @yudao-cli/cli@<version>`，再用 `yudao --version` 验证。源码开发场景则先执行 `pnpm install && pnpm build`，使用 `node apps/cli/dist/main.js`。

## exit 0 但有 warnings（degraded）
- `MENU_PATH_NORMALIZED`：path 已自动纠正（根级补 `/` 前缀 / 子级去掉 `/` 前缀）。确认纠正方向符合预期即可，无需重试。
- `CREDENTIALS_PERMS`：凭据文件权限过宽，`chmod 600 <路径>`。
- `LOGOUT_UPSTREAM_FAILED`：后端注销失败但本地凭据已清除，无需处理。
- `TENANT_PACKAGE_NO_CHANGE`：tenant package update 无任何变更，已跳过提交（幂等命中），无需处理。
- `TENANT_PACKAGE_CHANGED`：租户换套餐成功后的级联说明——tenant_admin 角色菜单已被后端重置为新套餐；普通角色取交集（只删不增）。向用户如实转述。
- `MENU_FILTERED_BY_PACKAGE`：assign-role-menu 请求的菜单超出了目标租户套餐范围，被后端剔除（对比 data.submitted 与 data.effective 的差值）。**不得声称全部分配成功**；需要更多菜单先改套餐。
- `MENU_ANCESTOR_PRUNED`：--remove-menu 连带移除了未点名的祖先目录（其子树内已无选中菜单）。逐个核对是否符合预期。
- `UPSTREAM_WRITE_MISMATCH`：提交后回读与请求不一致（疑似并发写入）。排查是否有其他进程在同时修改。

## exit 2 用法错误
- `USAGE_INVALID`：参数缺失/非法。看 `--help`。
- `MENU_PARENT_NOT_FOUND`：`--parent` 引用的菜单不存在。→ `yudao menu tree --json` 拿真实 id 重试。
- `MENU_PARENT_AMBIGUOUS`：按 name 匹配到多个（本系统同名菜单常见）。→ 改用 id。
- `MENU_PARENT_IS_BUTTON`：按钮不能作父级。→ `menu tree` 找上级目录/菜单。
- `MENU_FIELD_REQUIRED`：type 条件必填缺失（dir→path；menu→path+component；button→permission）。
- `MENU_REF_NOT_FOUND`：`--add-menu/--remove-menu` 引用的菜单不存在。→ `menu tree` 确认；注意 path 匹配单个菜单自身的 path 值，非全路径链。
- `MENU_REF_AMBIGUOUS`：菜单引用按 name 匹配到多个。→ 改用 id。
- `TENANT_PACKAGE_AMBIGUOUS`：套餐名匹配到多个。→ 改用数字 id。
- `TENANT_PACKAGE_MENUS_EMPTY`：套餐菜单集合运算结果为空——清空套餐菜单几乎必然是误操作（防误拦截）。确要空套餐用 `--from-file` 提交空 `menuIds` 数组。
- `ROLE_NAME_AMBIGUOUS`：角色名匹配到多个。→ `role list` 后改用 id。
- `USER_USERNAME_INVALID` / `USER_PASSWORD_INVALID`：用户名须 4-30 位字母数字、密码 4-16 位。修正后重试。
- `TENANT_EXPIRE_TIME_INVALID`：`--expire-time` 无法解析。支持 `2027-12-31` / `2027-12-31T10:00:00` / `+30d` / 毫秒时间戳。

## exit 3 配置错误
- `CONFIG_MISSING`：`.env.<profile>` 里没有 `VITE_BASE_URL`/`VITE_TENANT_ID`。→ 检查文件或用 `--base-url`/`--tenant-id` 覆盖。
- `PROFILE_NOT_FOUND`：`--profile` 指向的 env 文件不存在。
- `VISIT_TENANT_INVALID`：`--visit-tenant-id` / `YUDAO_VISIT_TENANT_ID` / env 文件里的 visit 值不是合法数字。修正后重试。

## exit 4 认证错误
- `AUTH_NO_CREDENTIAL`：未登录。→ `yudao auth login -u admin --password-stdin`。
- `AUTH_LOGIN_FAILED`：用户名/密码错。→ 核对 `.env.local` 的 `VITE_APP_DEFAULT_LOGIN_*`。
- `AUTH_SESSION_EXPIRED`：refreshToken 也过期（CLI 已自动清凭据）。→ 重新 login。
- `VISIT_TENANT_FORBIDDEN`：当前登录用户缺少 `system:tenant:visit` 权限，无法访问目标租户。→ 换管理员账号登录，或去掉 `--visit-tenant-id` 在本租户操作。

## exit 5 上游/业务错误
- `NETWORK_ERROR`：48080 没起或地址错。→ `curl -s http://localhost:48080/admin-api/system/tenant/get-id-by-name?name=test -H 'tenant-id: 1'` 验证连通。
- `UPSTREAM_BUSINESS`：后端 code!=0。message 含后端 msg（如"菜单名称已存在"）。按 msg 处理后重试。
- `MENU_HAS_CHILDREN`：先删子级或 `--force --yes`。
- `DICT_TYPE_HAS_DATA`：先删数据或 `--force`。
- `MENU_NOT_FOUND` / `CONFIG_NOT_FOUND`：id/key 不存在，重新查询。
- `TENANT_PACKAGE_NOT_FOUND`：套餐 id/name 不存在。→ `tenant package list` 确认。
- `TENANT_PACKAGE_USED`：套餐仍被租户绑定（后端硬约束，无 --force）。→ hint 里列了绑定租户名单，先 `tenant update <租户> --package <其他套餐>` 迁移或删除这些租户。
- `TENANT_NOT_FOUND`：租户 id/name 不存在。→ `tenant list` 确认。
- `TENANT_IS_SYSTEM`：系统租户（packageId=0）禁止修改/删除。→ 该租户的变更在系统租户身份下直接操作对应数据。
- `ROLE_NOT_FOUND` / `USER_NOT_FOUND`：角色/用户不存在。→ `role list` / `user list`（跨租户加 `--visit-tenant-id`）确认。

## exit 6 转换错误
- `TRANSFORM_INVALID_INPUT`：`--from-file` 的 NDJSON 有非法行，错误信息含行号与内容。

## exit 7 批量部分失败
- `BATCH_PARTIAL_FAILURE`：NDJSON 逐行 envelope 里找 `ok:false` 的行，修正后单独重跑（此时父级可能已创建成功，改用其 id）。

## 附：菜单"看不见"的 visit 陷阱
若 `--add-menu`/`menu tree` 找不到明明存在的菜单，先查 `yudao auth status --json | jq '.data.visitTenantId'`——visit 租户视角下菜单列表会被套餐过滤（1458 条 → 257 条是真实案例）。env 文件常驻 `VITE_VISIT_TENANT_ID` 是常见根因；`--visit-tenant-id 0` 单次退出后再试。
