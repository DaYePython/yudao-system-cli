# v1.2 设计稿评审（拆解决策点）

Type: grilling
Status: closed
Blocked by: 01
Resolved: 2026-08-24（与用户逐项拍板，见 Resolution）

## Question

`.scratch/v1.2-design-draft.md`（843 行，cli-design-master 产出）整体评审。上游事实已被 01 号研究票背书，评审焦点不在"对不对"而在"要不要这样做"——与用户逐项敲定设计稿中的关键决策与开放问题：

1. **命令分组命名（Q1）**：`tenant package`（从属于 tenant 名词，浅三级）vs 顶层 `tenant-package`（与 URL 前缀一致）——设计稿倾向前者，理由是套餐是租户体系从属概念、仿 dict type/data 先例。
2. **update 无 menu flags 时的行为（Q2）**：设计稿方案"只改 name/status/remark，menuIds 原样回传"（后端 menuIds 不变即无级联）；备选"update 必须带 menu flags"（更防呆但补丁语义不统一）。
3. **role/user 最小集边界（Q3）**：现含 role create + user list(page)；若实际场景只做"分配已有角色/用户"，role create 可砍、user list 可并入 simple-list。
4. **env 拼写兼容策略（Q4）**：双读（规范 VITE_VISIT_TENANT_ID 优先 + 兼容 VITE_VISTIT_TENANT_ID）vs 完全沿用旧拼写。
5. **是否需要编排命令（Q5）**：设计稿判断不需要（原子命令 + recipes 管道配方已覆盖，且保留 dry-run 检查点）；若用户预期"一条龙"是一个命令而非配方，此处重新设计。
6. **menuIds 增量模式语义**：--add-menu 目录=展开整棵子树 + 补祖先链（模拟前端 checkedKeys+halfCheckedKeys）；--remove-menu=子树收缩 + 祖先链收紧。这套树勾选语义是设计稿核心创新，确认符合直觉。
7. **tenant package delete 不提供 --force**（被占用是后端硬约束，无 CLI 侧合法清理路径——与 dict --force 的语义区分）。
8. **visit 三纪律**：仅带 Authorization 注入 / refresh 永不注入 / `0`=显式关闭。以及 §8.3 安全语义（跨租户近乎全能、env 常驻 visit 的作用域提示）是否满足用户的"使用配置里面的 VITE_VISTIT_TENANT_ID"预期。
9. **错误码 16 条 + warning 5 条**的命名与退出码归属抽查。
10. **（02 号票新增）空 menuIds 前置拦截去留**：A13 已实测后端接受空 menuIds（空套餐合法存在，库内已有人工空套餐）。设计稿 §4.2 现方案"集合结果为空 → exit 2 + --from-file 显式通道"是产品决策而非后端 mimic——确认保留（防误操作）还是取消（完全透传）。

## Resolution

2026-08-24 与用户逐项拍板（AskUserQuestion，前四项用户作答，后三项未作答按设计稿默认锁定并标注）：

| # | 决策 | 结果 | 方式 |
|---|---|---|---|
| Q1 命令分组 | `tenant package`（tenant 名词从属子命令，仿 dict type/data 先例） | ✅ 用户选定 | 显式作答 |
| Q2 update 默认 | 只改元信息：不带 menu flags 时 menuIds 原样回传（后端不变即无级联），补丁语义与 menu update 一致 | ✅ 用户选定 | 显式作答 |
| Q3 role/user 边界 | 含 role create + user list——"建自定义角色→配菜单→绑用户"全链可跑通 | ✅ 用户选定 | 显式作答 |
| Q4 env 拼写 | 双读兼容：VITE_VISIT_TENANT_ID（规范，优先）+ VITE_VISTIT_TENANT_ID（兼容回退）；进程 env 层只认 YUDAO_VISIT_TENANT_ID | ✅ 用户选定 | 显式作答 |
| Q5 一条龙形态 | 管道配方（menu create → tenant package update --add-menu 两步原子命令 + recipes/SKILL 文档），不做编排命令 | ⚠️ 默认锁定 | 未作答，按设计稿推荐 |
| Q10 空集拦截 | 保留：增量模式结果为空 → exit 2（防误操作，hint 不得声称后端必拒）；--from-file 显式提交空数组通道 | ⚠️ 默认锁定 | 未作答，按设计稿推荐 |
| 版本号 | v1.2.0（v1.1 已废除未发布，跳号，CHANGELOG 历史已标注） | ⚠️ 默认锁定 | 未作答，按设计稿推荐 |
| 6-9（增量语义/无--force/visit 三纪律/错误码） | 按设计稿原文执行，无修改 | — | 未单独立问（无竞争方案），实现中如遇不合理可回 04/05 号票重开 |

设计稿 §12.3 开放问题清零（已更新为"已拍板"）。04 号实现票（M5）解除阻塞，frontier 推进到实现链。
