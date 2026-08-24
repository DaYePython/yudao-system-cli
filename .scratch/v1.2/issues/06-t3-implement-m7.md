# M7 实现：Skill 与文档更新 + 发布 v1.2.0

Type: task
Status: closed
Blocked by: 05
Resolved: 2026-08-24（提交 `docs(v1.2-M7)`，v1.2.0 发布；全套 142/142 绿 + lint 通过）

## Question

（执行票，直接施工）按设计稿 §9/§10.3/§11-M7 收尾：SKILL.md、references 四件套、DESIGN.md 并入、CHANGELOG、发布 v1.2.0。

## Resolution

### 交付内容

- **SKILL.md**：frontmatter 触发词扩至租户体系全词汇（套餐/开通租户/分配角色/跨租户），负例改为 dept/post/data-scope/密码重置；操作总则新增 3 条——**总则 7**（跨租户写操作前从 auth status 读 visitTenantId 并报告实际作用租户，含"env 常驻 visit 陷阱"的处置指引）、**总则 8**（tenant package update 级联命令必须 dry-run → 念 diff+affectedTenants → 执行后报告同步租户数）、**总则 9**（assign-role-menu 对比 submitted/effective，剔除必须如实告知）；新增"租户体系 SOP"章节（两层级联机制 + 树勾选语义 + visit 语义）；场景表新增 7 行（开通租户全流程/新建套餐/套餐增减菜单/换套餐/自定义角色/建用户分配角色/发布到多租户）。
- **references 四件套**：cli-reference.md 增 `--visit-tenant-id` 全局 flag 与 tenant package/tenant/role/user/permission 六节 flags 总表；recipes.md 增一条龙发布配方（menu create → dry-run → 正式 → 验证）、租户环境一键拉起（CI）、visit 跨租户建用户分配角色配方 + env 常驻 visit 注意事项；troubleshooting.md 新错误码全量按退出码归位（exit 0 warnings 5 条、exit 2 八条、exit 3 一条、exit 5 九条）+ 末尾新增"菜单看不见的 visit 陷阱"排查条目（1458→257 真实案例）；boundaries.md 边界重划（"用户/角色/租户管理不适用"行移除，dept/post/data-scope/改密/批量 NDJSON 入界外，v1.2 支持清单附注）。
- **.env.example**：`VITE_VISIT_TENANT_ID` 规范拼写（注释态默认不启用）+ 常驻 visit 作用域警示 + 旧拼写兼容说明。
- **DESIGN.md**：§11 新增"v1.2：租户体系（已交付）"专章（M5/M6/M7 范围 + 8 条实测契约结论 + 7 条决策记录指针）；§12.1 术语表新增 7 条（套餐/访问租户/半选父节点/祖先链补全收紧/diff/affectedTenants/submitted-effective）；§11 v2 展望更新（user/role 全量 CRUD 与 dept/post/data-scope 留 v2，desired-state sync 扩租户实体）。
- **README**：定位句扩租户体系、常用命令增 v1.2 四条示例（dry-run 级联预演/租户创建/visit 建用户/分配角色）、测试节修正（pnpm test 单测+smoke / pnpm test:contract 契约）。
- **CHANGELOG**：v1.2.0 段（v1.1 跳号说明、Added 全量：visit 通道/tenant package/tenant/role/user/permission/错误码 15 条/Skill/测试 64 用例新增、后端契约差异实测 6 条）。
- 版本号 1.2.0 已在 M5 落地；`--help` 实测与 cli-reference.md 一致。

### M7 DoD 核对

- ✅ `--help` 输出与 cli-reference.md 快照一致（实测核对：全局 flags 表、tenant/role/user/permission 命令树与文档相符）；
- ✅ 设计稿实测回填（A8/A13/A15/A17 由 02 号票标注、A9 由 M5 标注、visit 可用性由 M6 标注；A10/A14/A16 以"不承诺/以字典为准/UPSTREAM_BUSINESS 兜底"处置，见 05 号票遗留节）；
- ⚠️ "未接触本项目的 Agent 仅凭 SKILL.md 完成两个场景"的人工验收未在本会话执行——SKILL 的场景表与总则均按可独立执行标准编写（每行序列完整可复制），建议用户在真实 Agent 会话中验收（这正是 skill 的使用场景本身）。

### 验证

- `pnpm -r build` + `YUDAO_CONTRACT_TEST=1 pnpm -r test`：**142/142 绿**（core 74 + cli 68）；`pnpm -r exec eslint src` 通过。

### v1.2 effort 全景

M5（`feat(v1.2-M5)`）→ M6（`feat(v1.2-M6)`）→ M7（`docs(v1.2-M7)`）三提交交付完整租户体系：tenant package / tenant / role / user / permission 五命令组 + `--visit-tenant-id` 跨租户通道 + Skill 调度层 + 文档。地图（`.scratch/v1.2/map.md`）全部工单关闭。
