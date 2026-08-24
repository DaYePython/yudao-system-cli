# Wayfinder map: yudao-system-cli v1.2（租户体系扩展）

> **Destination 达成（2026-08-24）**：v1.2.0 已发布（M5/M6/M7 三提交），全部工单关闭。本地图封存。

## Destination

v1.2.0 合入 main：`tenant package` / `tenant` / `role` / `user` / `permission` 命令组 + `--visit-tenant-id` 跨租户通道 + SKILL/references/DESIGN.md 同步——使"为租户开通一批菜单（建菜单→并套餐→级联验证）"与"给租户分配角色/用户"成为 Agent 可一条龙执行的命令序列。**✅ 已达成。**

## Notes

- 域：芋道(yudao)后端租户体系（套餐/租户/角色/用户/权限分配 + visit-tenant-id 跨租户机制）的 CLI 适配。
- **本 effort 执行纳入地图**（override "plan, don't do"，延续 v1.1 惯例）：决策票锁定后，task 型实现票（M5/M6/M7）直接施工到交付。
- grilling 票会话必须同时 call Skill 工具的 `grilling` 与 `domain-modeling`；research 票 call `research`。
- 参考资产（只读）：`origin/`（芋道管理前端 vue3 源码）——租户体系 API 形态与 visit-tenant-id 注入逻辑的参考实现；`.env.local` 指向本地后端 `http://localhost:48080/admin-api`（tenant 1，admin 超管）。`.env.example` 已有用户手加的 `VITE_VISTIT_TENANT_ID=2`（VISTIT 为既有拼写笔误）。
- 设计底稿：`.scratch/v1.2-design-draft.md`（cli-design-master 产出，843 行）——**上游 API 契约结论已探明并采信（见 01 号研究票归档），勿重复调研**；文档 §12.3 列了 5 个开放问题，全部并入 03 号评审票逐项拍板。
- 验证方式：单测 `pnpm -r test`；契约测试 `YUDAO_CONTRACT_TEST=1` 直连本地 48080（需真实租户种子数据，自建自清）；契约门控与仓库外验证惯例见 dev-verification-workflow 记忆。
- 文案中文、从现有代码风格；契约（flag/错误码/envelope）变更必须同步 DESIGN.md 与 references/cli-reference.md。
- 已探明事实（2026-08-24 调研，勿重复发现，详见 01 号票归档）：
  - **后端级联语义**：改租户 packageId → 后端自动重置该租户角色菜单（tenant_admin=新套餐全集，普通角色取交集）；改套餐 menuIds → 级联同步到所有绑定租户。「给租户分配套餐」= `PUT /system/tenant/update` 传新 packageId，无需也无法单独传 menuIds。
  - **visit-tenant-id**：header 名小写连字符，叠加在 `tenant-id` 之上，仅带 Authorization 的请求注入；后端要求登录用户持 `system:tenant:visit` 权限；跨租户时 @PreAuthorize 权限校验被短路（近乎全能）；refresh-token/login 豁免。本地后端版本是否含 TenantVisitContextInterceptor 未验证（A11 关联）。
  - 租户 create 后端级联建 tenant_admin 角色 + 管理员用户；user create 不收 roleIds（角色分配独立走 permission assign-user-role）；assign-role-menu 跨租户时超套餐菜单被后端静默剔除。
  - 租户 page 无 packageId 过滤参数（找绑定租户须 CLI 全量翻页侧过滤）；系统租户 packageId=0 不可改删；被绑定的套餐不可删。

## Decisions so far

- [租户体系 API 契约全解](issues/01-r1-tenant-api-contract.md)：套餐/租户/角色/用户/permission 端点、级联语义、visit-tenant-id 机制、权限标识——v1.2 设计的全部上游事实输入。
- [后端假设验证 A8/A13/A15/A17](issues/02-r2-backend-contract-verify.md)：A15/A17 符合假设；**A8/A13 被推翻**——page 也含 menuIds（list 可直接展示菜单数），后端接受空 menuIds（空套餐合法，空集拦截降级为产品决策，进 03 号票决策点 10）。
- [v1.2 设计评审](issues/03-g1-design-review.md)：Q1-Q4 用户显式拍板（`tenant package` 分组 / update 只改元信息 / role create+user list 全链 / env 双读兼容），Q5+空集拦截+版本号按推荐锁定——设计稿开放问题清零，定稿。
- [M5 实现：visit 基础设施 + tenant package 命令组](issues/04-t1-implement-m5.md)：http visit 三纪律、resolve 双读链、menu-set 集合运算、tenant package 五命令（dry-run diff+affectedTenants 同构/幂等跳过）；单测 66 + 契约 15 全绿；**实现期发现：后端 get 不存在套餐返回 code=0+data:null**（M6 tenant 解析沿用此空判）。
- [M6 实现：tenant + role/user/permission 最小集](issues/05-t2-implement-m6.md)：tenant 五命令（密码三形态/换套餐级联提示/系统租户拦截）、role/user/permission 命令（assign 复用 menu-set + submitted/effective 回读对比）；全套 142/142 绿。**关键实测：本地后端 visit 拦截器可用（跨租户建用户/分配角色全链通过）；visit 常驻 env 会让所有请求落到 visit 租户（simple-list 被套餐过滤 1458→257）**——`.env.local` 已注释该行，M7 的 SKILL 总则 7（写前报告实际作用租户）升级为必须。
- [M7 实现：Skill 与文档 + 发布 v1.2.0](issues/06-t3-implement-m7.md)：SKILL.md（租户 SOP + 总则 3 条 + 场景 7 行）、references 四件套、.env.example 规范拼写、DESIGN.md v1.2 专章、CHANGELOG、README；142/142 + lint 通过；提交 `docs(v1.2-M7)`。唯一未执行项：SKILL 的人工 Agent 验收（建议在真实会话中做——那正是 skill 的使用场景）。
- [v1.2 设计稿（cli-design-master 产出）](../../.scratch/v1.2-design-draft.md)：命令树/envelope diff 契约/错误码 16 条/visit 三纪律/里程碑 M5-M7——已评审定稿，实现完成后并入 DESIGN.md。（资产票。）

## Not yet specified

- **契约测试假设验证的固化**（A10/A14/A16）：A10 级联清理未显式断言、A16 套餐名唯一性未实测——均为文档措辞问题，M7 收尾时在设计稿 §1.4 标注实测状态即可（不再单独毕业工单）。
- **visit 机制向后兼容**：~~本地后端是否支持 visit-tenant-id~~ **已实测支持**（M6 契约测试跨租户全链通过，见 05 号票归档）。
- **发布节奏**：v1.2.0 直接发布（03 号票已锁定版本号，v1.1 跳号）——M7 执行。

## Out of scope

（继承 v1 地图边界 + 本 effort 明确排除）
- role/user 全量 CRUD（update/delete/update-password/update-status）、dept/post 模块、data-scope——v2。
- export-excel 与二进制输出豁免、所有 delete-list 批量端点——v2。
- 套餐/租户的 NDJSON 批量创建（--from-file 仅单 JSON）——低频，v2 需要再加。
- 交互式菜单树勾选 UI（TTY 也没有）——增量 flags 是非交互等价物。
- v1.1 遗留（API 加密/captcha 适配）——永久不开发（前地图已废除）。
- 改造 `origin/` 前端源码（只读参考）。
