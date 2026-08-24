# v1.1 收尾与发布

Type: task
Status: closed-out-of-scope（2026-08-24 用户决策废除 v1.1，不开发，见 map.md 顶部说明）
Blocked by: 07, 08

## Question

交付收尾（本 effort 执行纳入地图）：

1. 全量验证：`pnpm -r test` 绿；`YUDAO_CONTRACT_TEST=1` 契约层绿；`--help` 输出与 cli-reference.md 快照一致；仓库外全局 bin 冒烟。
2. 文档四件套同步：DESIGN.md（§8.4/§11 v1.1 标注已实测回填）、README、SKILL.md、references/troubleshooting 按新退出码成文。
3. CHANGELOG.md 增加 v1.1 条目；package.json 版本号 bump（1.0.x → 1.1.0）。
4. 合入 main（commit 规范沿用 conventional commits 中文风格）。

完成即抵达 Destination。
