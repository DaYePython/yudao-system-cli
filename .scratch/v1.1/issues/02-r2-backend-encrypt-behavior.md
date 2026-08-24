# 后端加密过滤行为与本地后端现状（web 查证 + 本地探测）

Type: research
Status: closed-out-of-scope（2026-08-24 用户决策废除 v1.1，不开发，见 map.md 顶部说明）

## Question

DESIGN.md §8.4 设想"后端 `get-key` 探测"，但本地前端版本用**静态 env 密钥**且本地探测 `POST /admin-api/system/captcha/get-key` 返回 401——**对齐这两代机制，确定 CLI 的 auto 探测应依据什么**：

1. web 查证 ruoyi-vue-pro（芋道 yudao 单体版，GitHub: YunaiV/ruoyi-vue-pro）后端的 API 加密实现：`ApiEncryptFilter`（或同名组件）在哪个模块、什么配置项开启（`yudao.security.api-encrypt.*`?）、**判定请求需解密的依据**（`X-Api-Encrypt` 头存在即解密？）、**响应何时加密**（仅当请求带了加密头？还是配置开关全局生效？）、密钥配置在哪（application.yaml 明文 key?）。
2. 后端是否存在 `get-key` 类端点（动态下发 AES 密钥）？若存在，在哪个版本引入、路由是什么、是否免登录？若不存在，确认密钥只能静态配置。
3. 登录/刷新端点是否被后端过滤器豁免（与前端 `isEncrypt: false` 呼应）？密码字段有独立 RSA 加密逻辑吗（`origin/src/utils/jsencrypt.ts` 的用途——是登录密码加密还是 API 加密）？
4. 本地 48080 后端现状探测（可 curl，带 `tenant-id: 1` 头）：向 `POST /admin-api/system/auth/login` 发一个带 `X-Api-Encrypt: true` 头的假密文 body，观察响应差异（400/解密错误码 vs 正常业务错）；探测 `captcha-enable` 401 是端点不存在还是权限拦截（对比一个确定不存在的路径的响应）。
5. 结论必须回答：**`YUDAO_ENCRYPT=auto` 的探测算法应该是什么**（静态配置密钥即可工作？探测请求？响应头自适应？），并给出依据。

产出写入本工单 `## Answer`：后端行为清单（带源码/文档 URL 引用）+ 本地探测记录 + auto 探测算法建议。
