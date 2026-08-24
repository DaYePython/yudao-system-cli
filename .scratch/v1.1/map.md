# Wayfinder map: yudao-system-cli v1.1（加密 + 验证码扩展）

> **状态：已废除（2026-08-24 用户决策）**。v1.1 标记为不开发功能：本工具要求后端**不开启** API 加密与登录验证码，无需适配。Destination 撤回，全部未决工单（02/04/05/06/07/08/09）已关闭为 out-of-scope；研究票 01/03 的结论保留归档（前端加密契约与滑块验证码契约，若未来重开可直接复用）。README「使用前提」与 DESIGN.md §1.4/§2.3/§8.4/§11 已同步标明。

## Destination

（已撤回）原定：v1.1 交付合入 main——AES 加密拦截器 + captcha 两段式登录 + 契约测试/文档。

## Notes

- 域：CLI 适配芋道(yudao)后端的 X-Api-Encrypt 接口加密与 AJ-Captcha 滑块验证码。
- **本 effort 执行纳入地图**（override "plan, don't do"）：决策票（04/05）锁定后，task 型实现票（07/08/09）直接施工到交付。
- grilling 票会话必须同时 call Skill 工具的 `grilling` 与 `domain-modeling`；research 票 call `research`。
- 参考资产（只读）：`origin/` 是芋道管理前端（vue3）源码——加密与验证码的参考实现就在里面；`.env.local` 指向本地后端 `http://localhost:48080/admin-api`（tenant 1）。
- 验证方式：单元测试在 packages/core / apps/cli（`pnpm -r test`）；契约测试需 `YUDAO_CONTRACT_TEST=1` 直连本地 48080 真后端。
- 文案中文、从现有代码风格；契约（flag/错误码/envelope）变更必须同步 DESIGN.md 与 references/cli-reference.md。
- 已探明事实（2026-08-24，勿重复发现）：
  - 本地后端 `POST /admin-api/system/captcha/get`（body `{"captchaType":"blockPuzzle"}`，带 `tenant-id` 头）**免登录可用**，返回 `repCode:"0000"` + 动态 `secretKey`（16 字符）+ 滑块图 Base64；
  - `GET /system/auth/captcha-enable` 与 `POST /system/captcha/get-key` 均返回 401"账号未登录"（端点是否存在/是否需登录待 02/03 查证）；
  - 本地后端当前**未开启请求加密**（v1.0 CLI 明文一直工作正常）；
  - `packages/core/src/api/http.ts` 目前**没有** RequestInterceptor 链与 captchaProvider——DESIGN.md §8.4 所称"预留"仅在文档层，v1.1 需实际引入；
  - 前端加密形态：AES-256-ECB/PKCS7、32 位 UTF-8 密钥、CryptoJS Base64 输出；请求体整体替换为密文字符串并加 `X-Api-Encrypt: true` 头；响应按同名响应头判定解密；login 请求显式豁免（`isEncrypt: false`）；密钥来自前端静态 env（`VITE_APP_API_ENCRYPT_*`），**此前端版本无 get-key 动态取钥**。

## Decisions so far

- [前端加密契约全解（origin/ 源码研究）](issues/01-r1-frontend-encrypt-contract.md)：AES-256-ECB/PKCS7、请求/响应两把 32 位密钥、裸 Base64 密文体 + `X-Api-Encrypt: true` 头、逐请求 opt-in（全前端仅 login 显式 false）——归档知识，不再实施。
- [滑块验证码契约全解（origin/ 源码 + 本地后端联调研究）](issues/03-r3-captcha-contract.md)：`captchaVerification` = Base64(AES-128-ECB(token + "---" + {x,y:5}), get 返回的动态 secretKey)，check 一次即消费 token——归档知识，不再实施。
- （2026-08-24）用户决策：废除 v1.1，永久不开发加密/验证码适配，要求后端保持两项关闭。

## Not yet specified

（随废除清空——原列错误模型/滑块页面 prototype/两段式编排等 fog 均不再毕业。）

## Out of scope

**整个 v1.1 effort 自 2026-08-24 起划为 out of scope**（用户决策）：API 加密适配、captcha 两段式登录、`YUDAO_ENCRYPT` 探测——一律不开发。下述原定边界同此：
- RSA 加密分支（`VITE_APP_API_ENCRYPT_ALGORITHM=RSA`）：本地前端默认 AES，DESIGN.md §11 v1.1 亦仅 AES；若 04 认定必须支持再显式重开。
- v2 展望全部条目（DESIGN.md §11）：user/role/dept/post 模块、MCP 端、export-excel、desired-state sync。
- 引入芋道后端（ruoyi-vue-pro）完整源码仓到本仓库——按需 web 查证即可。
- 改造 `origin/` 前端源码（仅作参考实现阅读）。
