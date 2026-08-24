# 实现加密拦截器与 auto 探测

Type: task
Status: closed-out-of-scope（2026-08-24 用户决策废除 v1.1，不开发，见 map.md 顶部说明）
Blocked by: 04, 06

## Question

按 04 的决策实现（本 effort 执行纳入地图）：

1. `packages/core/src/api/http.ts` 引入 RequestInterceptor 链（DESIGN.md §8.4 的"预留"落为实码），插入 AES 拦截器（node:crypto `aes-256-ecb`，按 01 的复刻对照表实现请求加密/响应解密，login/refresh 豁免与前端一致）。
2. `packages/core/src/config/resolve.ts` 增加 `YUDAO_ENCRYPT`/密钥配置项（走现有 pick 优先级链），`auth status` sources 快照同步展示。
3. auto 探测按 04 定的算法实现。
4. 错误模型按 04（新错误码/退出码），envelope meta 标注。
5. 单测：加密/解密 roundtrip、密钥缺失/长度错、豁免清单、auto 探测分支；契约测试（`YUDAO_CONTRACT_TEST=1`，依赖 06 的后端环境）覆盖明文 CLI 对加密后端的成功路径。
6. 同步 DESIGN.md §8.4（"预留"改为实现描述）与 references/cli-reference.md。
