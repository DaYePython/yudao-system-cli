# M5 实现：visit 基础设施 + tenant package 命令组

Type: task
Status: open
Blocked by: 02, 03

## Question

（执行票，直接施工）按评审定稿的设计稿 §3/§4.2/§7/§8/§11-M5 实现：

- `packages/core/src/api/http.ts`：ApiClient 增 visitTenantId?（三条纪律：仅带 Authorization 注入 / refresh 永不注入 / 0=显式不发送）；
- `packages/core/src/config/resolve.ts`：visitTenantId 优先级链（flag > YUDAO_VISIT_TENANT_ID > VITE_VISIT_TENANT_ID > VITE_VISTIT_TENANT_ID > 不发送）；
- `packages/core/src/tenant/menu-set.ts`：子树展开/祖先链补全与收紧/diff/空集拦截（纯函数，100% 分支覆盖）；
- `apps/cli`：`--visit-tenant-id` 全局 flag、auth status 增 visitTenantId/visitTenantSource、`tenant package` 五命令（list/get/create/update/delete，update 含 dry-run diff + affectedTenants + 幂等跳过）；
- 单测（visit 注入矩阵含 refresh 反向断言、menu-set 100%）+ 契约测试（A8/A13/A15/A17 结论回填；dry-run 与正式 diff 同构断言）；
- DoD 见设计稿 §11 M5。

## Resolution

（完成后填写：提交记录、契约验证结论、遗留问题）
