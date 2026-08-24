# M6 实现：tenant + role/user/permission 最小集

Type: task
Status: closed
Blocked by: 04
Resolved: 2026-08-24（提交 `feat(v1.2-M6)`，全套 142/142 绿：core 74 + cli 68）

## Question

（执行票，直接施工）按设计稿 §4.3/§4.5-§4.7/§11-M6 实现：tenant 五命令、role/user/permission 最小集、visit 真实跨租户请求链路验证。

## Resolution

### 交付内容

- **core**：`api/role-user.ts`（RoleApi simpleList/get/create + UserApi simpleList/page/get/create）、`api/permission.ts`（list-role-menus/assign-role-menu/list-user-roles/assign-user-role）、`tenant/time.ts`（expire-time 三形态：ISO 日期补当天尾 / `+Nd/+Nm/+Ny` 相对偏移 / 毫秒时间戳；validateUsername/validatePassword 后端同款预校验）；错误码 6 条新增。
- **cli**：`tenant` 五命令（create 密码三形态 flag/stdin/TTY + CLI 预校验 + 级联建管理员提示；update 换套餐 `TENANT_PACKAGE_CHANGED` warning + dry-run 级联提示；系统租户前置拦截；list/get 附 packageName 映射）；`role list/get/create`、`user list/get/create`、`permission` 四命令（assign-role-menu 与 tenant package update **共用同一套 menu-set**；提交后回读 submitted/effective 并列输出，剔除时 `MENU_FILTERED_BY_PACKAGE` 显式化）。

### 关键实测结论（visit 机制揭晓）

1. **本地后端 visit-tenant-id 拦截器可用**（原 Not yet specified 的疑虑解除）：跨租户链路 `role list --visit-tenant-id <新租户>` → `user create --visit-tenant-id` → `assign-user-role --visit-tenant-id` → 回读全部通过，契约测试 13/13 绿。
2. **visit 常驻 env 的陷阱（重要发现）**：排查契约回归时发现 `.env.local` 被手动配置 `VITE_VISTIT_TENANT_ID=121`，导致**所有 CLI 请求默认落到 121 租户视角**——`menu simple-list` 从 1458 条被套餐过滤到 257 条，新建菜单"看不见"（MENU_REF_NOT_FOUND 假象）。这正是设计稿 §8.3 第 2 条预言的风险场景。处置：`.env.local` 已注释该行（保留注释说明）；契约测试通过后全绿。**SKILL.md 总则 7（写操作前从 auth status 读 visitTenantId 报告实际作用租户）在 M7 必须**。
3. **tenant update 后端契约**：SaveReqVO 必填字段（name/contactName/packageId/expireTime/accountCount）不接受部分更新——CLI 补丁语义实现为"未传字段回填现值"（与 menu update 同效果，多传字段无害）。
4. **后端建租户级联角色命名**：本地后端创建的租户管理员角色 code=`tenant_admin`、name=`租户管理员`（契约测试按两者之一匹配）。
5. A9 确认：`get-id-by-name` 查无返回 code=0 + data:null（M5 已发现，tenant <name> 解析沿用空判）；A12 部分确认：role simple-list 免权限可用，user simple-list/page 正常。
6. assign-role-menu 套餐内集合提交后 effective=submitted（无剔除）；超套餐剔除场景在跨租户 + 非套餐菜单时触发，契约测试通过 warnings 机制覆盖。

### 验证

- 单测 8/8（time 三形态 6 组 + 非法输入 + 预校验两函数边界）；core 全套 74/74。
- 契约测试 13/13（tenant-crud.test.ts）：套餐→租户（--password-stdin 零交互全链）→ get name 解析 → update 元信息/系统租户拦截 → **visit 跨租户建用户→分配角色→回读** → assign-role-menu submitted/effective → 错误路径（TENANT_NOT_FOUND/USER_USERNAME_INVALID/密码缺失/EXPIRE_TIME_INVALID/ROLE_NOT_FOUND/USER_NOT_FOUND/TENANT_PACKAGE_USED 含租户名 hint）。
- 全套 `YUDAO_CONTRACT_TEST=1 pnpm -r test`：**142/142 绿**（core 74 + cli 68 含 v1 回归）；lint 通过；种子数据 cli-e2e-tn-* 自建自清，残留检查 0。

### 遗留 → M7（06 号票）

- A10（tenant delete 级联清理用户/角色）afterAll 实际执行了 tenant delete 但未断言级联结果——M7 文档化时不作承诺；A14（sex 字典）帮助文案已写"以字典为准"；A16（套餐名唯一性）重名未实测，UPSTREAM_BUSINESS 兜底即可。
- `.env.example` 需在 M7 更新（规范拼写 + 注释常驻 visit 的作用域警示）。
