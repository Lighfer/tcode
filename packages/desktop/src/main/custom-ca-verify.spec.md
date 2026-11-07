# 自定义根证书的证书校验

## 范围

设置 → 常规 → 自定义证书（`httpProxyCaCertPath`）填写 PEM 根证书路径后：

- 模型、MCP、命令工具：由 `NODE_EXTRA_CA_CERTS` 注入，Node 请求直接信任该根证书。
- 应用界面（`defaultSession`）与内置浏览器（`embedded-browser` 分区）：Chromium 网络栈不读取 `NODE_EXTRA_CA_CERTS`，由
  `customCaCertificateVerify.ts` 提供的 `setCertificateVerifyProc` 校验过程补齐。同一份校验过程挂在这两个 Session 上，由
  `desktopNetworkPolicy.ts` 装配；「忽略证书校验」（内置浏览器）比自定义根证书更宽松，同时配置时按前者生效。

## 规则

校验过程只在 Chromium 默认校验未通过时介入，按下面顺序判断：

1. 校验结果为 `OK`：交还 Chromium 默认校验，不介入。
2. 服务器发送的链（`certificate`、`validatedCertificate` 沿 `issuerCert`）里出现与自定义根证书指纹相同的证书：放行。
3. 校验结果为 `net::ERR_CERT_AUTHORITY_INVALID`，且服务器发送的链被某个自定义根证书实际签发：放行。
   - 私有 CA 的服务器通常只发送叶子证书，Chromium 构建出的链里没有根证书，第 2 条命中不了；此时用 Node 的
     `X509Certificate.checkIssued` 与 `verify` 核对签发关系（名称与密钥标识匹配，且签名能被根证书公钥验证）。
   - 链内每一级必须真的签发了前一级，才能继续向上比对；链被打断、证书无法解析时不放行。
   - 只处理「无法链到受信根」这一种错误。主机名不符、证书过期、已吊销等错误不因签发关系被放行，交还 Chromium 默认校验。
4. 其余情况交还 Chromium 默认校验。

## 边界

- 自定义根证书只能来自设置页显式填写的本机路径；路径为空、文件缺失、不含证书或解析失败时不生成校验过程，并记录警告，
  Session 继续使用 Chromium 默认校验。
- 不增加任何网络请求，不读取系统环境变量，不改变外联清单；零外联验证方法见 `docs/egress-verification.md`。
- 校验过程不检查根证书的 `basicConstraints` 与密钥用途：根证书由用户显式提供并信任，这里只确认签发关系。

## 验收

- `customCaCertificateVerify.test.ts`：只发送叶子证书、经中间证书、根证书在链内三种放行路径；无关根证书、链被打断、
  其它错误类型、校验结果为 `OK` 的不放行路径；路径为空、文件缺失、不含证书的降级与警告。
- 真实客户端：用私有 CA 签发的本机 HTTPS 站点，在内置浏览器里打开；未配置自定义证书时显示证书不受信任，配置并重启后正常打开，
  站点证书的主机名与访问地址不符时仍然拒绝。
