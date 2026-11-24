# 自定义根证书的证书校验

## 范围

设置 → 常规 → 自定义证书（`httpProxyCaCertPath`）填写 PEM 根证书路径后：

- 模型、MCP、命令工具：由 `NODE_EXTRA_CA_CERTS` 注入，Node 请求直接信任该根证书。
- 应用界面（`defaultSession`）、自动更新（`autoUpdater.netSession`）与内置浏览器（`embedded-browser` 分区）：Chromium 网络栈不读取 `NODE_EXTRA_CA_CERTS`，由 `customCaCertificateVerify.ts` 提供的 `setCertificateVerifyProc` 校验过程补齐。同一份校验过程挂在这些 Session 上，由 `desktopNetworkPolicy.ts` 装配；「忽略证书校验」（内置浏览器）比自定义根证书更宽松，同时配置时按前者生效。

## 规则

校验过程只在 Chromium 默认校验因未知根证书失败时介入：

1. 校验错误码不是 `net::ERR_CERT_AUTHORITY_INVALID`（`-202`；非默认放行且非其余错误）：交还 Chromium 默认校验，不介入。
2. 先核对叶子证书主体与 `request.hostname` 匹配（`checkServerIdentity`），再沿服务器呈递链使用 `pkijs` `CertificateChainValidationEngine` 校验证书链签名、有效期、CA 资格与可信锚；若呈递单张自签名叶证书且与用户显式配置证书完全一致并处于有效期内，则构成显式单证书信任路径。
3. 对已验证路径补充执行 TLS 安全策略：
   - 不支持或解析失败的 critical 扩展拒绝放行。
   - 检查路径中各级 `NameConstraints`（per-CA 独立约束 DNS 与 IP 子树），受约束叶证书必须携带可核对的 SAN；`dNSName` SAN 支持合法左端通配符（如 `*.intranet.corp`），但必须完全落入 `permittedSubtrees` 且不得覆盖 `excludedSubtrees` 中的任意受限域名。
   - 检查 `keyUsage`（叶子需包含 `digitalSignature`，上级需包含 `keyCertSign` 且 `basicConstraints.cA === true`）、`extKeyUsage`（存在时必须包含 `serverAuth` 或 `anyExtendedKeyUsage`）与 `pathLenConstraint`。
   - 拒绝弱签名算法（MD5 / SHA-1 / 使用 SHA-1 的 RSA-PSS）与小于 2048 位的 RSA 密钥。
4. 只处理「无法链到受信根」这一种错误；主机名不符、证书过期、已吊销等错误不因签发关系被放行，交还 Chromium 默认校验。

## 边界

- 自定义根证书只能来自设置页显式填写的本机路径；路径为空、文件缺失、不含证书或解析失败时不生成校验过程，并记录警告，Session 继续使用 Chromium 默认校验。
- 不增加任何网络请求，不读取系统环境变量，不改变外联清单；零外联验证方法见 `docs/egress-verification.md`。

## 验收

- `customCaCertificateVerify.test.ts`：直签叶子、经中间证书、根证书在链内、显式单证书信任等放行路径；无关根证书、断链、主机名不符、弱 RSA 密钥、未知 critical 扩展、`NameConstraints` 越界、其余错误码、`OK` 时的拒放行路径；路径为空、文件缺失、不含证书的降级与警告。
- 真实客户端：用私有 CA 签发的本机 HTTPS 站点，在内置浏览器里打开；未配置自定义证书时显示证书不受信任，配置并重启后正常打开，站点证书的主机名与访问地址不符时仍然拒绝。
