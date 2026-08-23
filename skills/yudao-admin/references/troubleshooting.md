# troubleshooting.md — 按退出码排查

## exit 0 但有 warnings（degraded）
- `MENU_PATH_NORMALIZED`：path 已自动纠正（根级补 `/` 前缀 / 子级去掉 `/` 前缀）。确认纠正方向符合预期即可，无需重试。
- `CREDENTIALS_PERMS`：凭据文件权限过宽，`chmod 600 <路径>`。
- `LOGOUT_UPSTREAM_FAILED`：后端注销失败但本地凭据已清除，无需处理。

## exit 2 用法错误
- `USAGE_INVALID`：参数缺失/非法。看 `--help`。
- `MENU_PARENT_NOT_FOUND`：`--parent` 引用的菜单不存在。→ `yudao menu tree --json` 拿真实 id 重试。
- `MENU_PARENT_AMBIGUOUS`：按 name 匹配到多个（本系统同名菜单常见）。→ 改用 id。
- `MENU_PARENT_IS_BUTTON`：按钮不能作父级。→ `menu tree` 找上级目录/菜单。
- `MENU_FIELD_REQUIRED`：type 条件必填缺失（dir→path；menu→path+component；button→permission）。

## exit 3 配置错误
- `CONFIG_MISSING`：`.env.<profile>` 里没有 `VITE_BASE_URL`/`VITE_TENANT_ID`。→ 检查文件或用 `--base-url`/`--tenant-id` 覆盖。
- `PROFILE_NOT_FOUND`：`--profile` 指向的 env 文件不存在。

## exit 4 认证错误
- `AUTH_NO_CREDENTIAL`：未登录。→ `yudao auth login -u admin --password-stdin`。
- `AUTH_LOGIN_FAILED`：用户名/密码错。→ 核对 `.env.local` 的 `VITE_APP_DEFAULT_LOGIN_*`。
- `AUTH_SESSION_EXPIRED`：refreshToken 也过期（CLI 已自动清凭据）。→ 重新 login。

## exit 5 上游/业务错误
- `NETWORK_ERROR`：48080 没起或地址错。→ `curl -s http://localhost:48080/admin-api/system/tenant/get-id-by-name?name=test -H 'tenant-id: 1'` 验证连通。
- `UPSTREAM_BUSINESS`：后端 code!=0。message 含后端 msg（如"菜单名称已存在"）。按 msg 处理后重试。
- `MENU_HAS_CHILDREN`：先删子级或 `--force --yes`。
- `DICT_TYPE_HAS_DATA`：先删数据或 `--force`。
- `MENU_NOT_FOUND` / `CONFIG_NOT_FOUND`：id/key 不存在，重新查询。

## exit 6 转换错误
- `TRANSFORM_INVALID_INPUT`：`--from-file` 的 NDJSON 有非法行，错误信息含行号与内容。

## exit 7 批量部分失败
- `BATCH_PARTIAL_FAILURE`：NDJSON 逐行 envelope 里找 `ok:false` 的行，修正后单独重跑（此时父级可能已创建成功，改用其 id）。
