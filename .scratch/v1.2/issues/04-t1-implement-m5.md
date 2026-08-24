# M5 实现：visit 基础设施 + tenant package 命令组

Type: task
Status: closed
Blocked by: 02, 03
Resolved: 2026-08-24（提交 `feat(v1.2-M5)`，单测 66/66 + 契约 15/15 全绿）

## Question

（执行票，直接施工）按评审定稿的设计稿 §3/§4.2/§7/§8/§11-M5 实现：http visitTenantId 三纪律、resolveConfig 双读链、menu-set 集合运算、`tenant package` 五命令、单测与契约测试。

## Resolution

### 交付内容

- **core/http.ts**：`ApiClient` 增 `visitTenantId?`；`doRequest` 仅在带 Authorization 时注入 `visit-tenant-id` 头（对齐前端行为）；`refresh()` 手工 headers 永不注入（代码注释标注纪律防重构误加）。
- **core/config/resolve.ts**：visitTenantId 优先级链 flag（0=显式不发送）> `YUDAO_VISIT_TENANT_ID` > `VITE_VISIT_TENANT_ID`（规范拼写优先）> `VITE_VISTIT_TENANT_ID`（兼容回退）> 不发送；非法值 `VISIT_TENANT_INVALID`（exit 3）；sources 快照记录来源。
- **core/tenant/menu-set.ts**（纯函数）：`resolveMenuRef`（id|/path|name 三形态，按钮可命中，NOT_FOUND/AMBIGUOUS）、`applyMenuSetOps`（add=子树展开+祖先链补全；remove=子树收缩+祖先链收紧，收紧判定排除祖先链自身；混合先 add 后 remove；`prunedAncestors` 逐个上报未点名祖先）、`describeMenuIds`（diff 详情含 name/type）。
- **core/api/tenant.ts**：TenantPackageApi（page/get/create/update/delete/simpleList）+ TenantApi（M6 用，先落 API 层）。
- **core/errors.ts**：新注册 9 条（TENANT_PACKAGE_NOT_FOUND/AMBIGUOUS/USED/MENUS_EMPTY、TENANT_NOT_FOUND/IS_SYSTEM、MENU_REF_NOT_FOUND/AMBIGUOUS、VISIT_TENANT_INVALID）。
- **cli**：`--visit-tenant-id` 全局 flag（buildApiClient 预校验非法值）；`auth status` 增 `visitTenantId`/`visitTenantSource` 字段与人类模式 visit 行；`tenant package` 五命令全部落地——update 的 dry-run 与正式执行同构输出 `{diff:{added,removed}, affectedTenants, body}`，幂等（无变更 warning `TENANT_PACKAGE_NO_CHANGE` 跳过提交），空集防误操作拦截（`--from-file` 空数组显式放行），绑定租户全量翻页侧过滤；版本号 1.2.0。

### 实现期修正（相对设计稿）

1. **menu-set 祖先链收紧判定**：初版"祖先子树内还有选中节点则保留"会把祖先链自身（半选父节点随行标记）误当支撑节点导致永不收紧——判定时排除祖先链自身后行为对齐树控件。
2. **后端 get 不存在的套餐返回 `code=0 + data:null`**（非业务错误码）——resolvePackageRef 增加空判（实测发现，A9 同款行为，tenant get <name> 在 M6 沿用此判定）。
3. update 的 data 补 `status`/`remark` 字段（契约测试断言 remark 落库时发现缺失）。

### 验证结论

- 单测 66/66（visit 注入矩阵 7 用例含 refresh 反向断言 + menu-set 16 用例全覆盖 + 既有 43 回归）；
- 契约测试 15/15（YUDAO_CONTRACT_TEST=1 直连 48080：三级菜单→create --add-menu 子树展开→dry-run 不落库→正式执行 diff 同构→幂等跳过→无 menu flags 只改元信息→空集/MENU_REF/互斥/NOT_FOUND 错误路径→delete）；种子数据 `cli-e2e-pkg-*` 自建自清，残留检查无；
- M5 DoD 演示配方实测：`tenant package update 普通套餐 --add-menu 1 --dry-run` 正确输出 diff（+76 菜单）与 affectedTenants（测试租户 122、小租户 121）——级联影响报告链路真实可用；
- e2e smoke 与 lint 通过；`pnpm -r build` 无类型错误。

### 遗留 → M6

- A9 的 CLI 侧判定已实测固化（get-id-by-name 空判同 data:null 形态）；A16（套餐名唯一性）契约测试中重名未触发，M6 验证；
- `tenant` 五命令、role/user/permission 最小集、visit 真实跨租户请求链路（本地后端是否支持 TenantVisitContextInterceptor 的揭晓点）全部在 05 号票。
