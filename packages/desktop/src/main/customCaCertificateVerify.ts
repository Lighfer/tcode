import { X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Session } from "electron";

type CertificateVerifyProc = NonNullable<Parameters<Session["setCertificateVerifyProc"]>[0]>;

/** Electron 证书对象里本模块用到的字段；`issuerCert` 只包含 Chromium 已构建出的链。 */
interface CertificateLike {
  data?: string;
  fingerprint?: string;
  issuerCert?: CertificateLike | null;
}

interface CustomCaLogger {
  warn: (...args: unknown[]) => void;
}

const USE_CHROMIUM_DEFAULT_VERIFICATION = -3;
const ACCEPT_CERTIFICATE = 0;
const MAX_CERTIFICATE_CHAIN_DEPTH = 16;

/** Chromium 在叶子证书无法链到系统受信根时给出的校验结果。 */
const AUTHORITY_INVALID_RESULT = "net::ERR_CERT_AUTHORITY_INVALID";

/**
 * 读取设置页配置的 PEM 根证书并生成证书校验过程。
 *
 * 路径为空、文件不含证书或读取失败时返回 null（失败只记警告），此时 Session 继续使用 Chromium 默认校验。
 */
export async function createCustomCaCertificateVerifyProcFromFile(
  caCertPath: string | undefined,
  logger: CustomCaLogger,
): Promise<CertificateVerifyProc | null> {
  const trimmed = caCertPath?.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const trustedCertificates = readCustomCaCertificatesFromPem(await readFile(trimmed, "utf8"));
    if (trustedCertificates.length === 0) {
      logger.warn(`[desktop-network] custom CA file contains no certificates: ${trimmed}`);
      return null;
    }
    return createCustomCaCertificateVerifyProc(trustedCertificates, logger);
  } catch (error) {
    logger.warn(`[desktop-network] failed to load custom CA file: ${trimmed}`, error);
    return null;
  }
}

function createCustomCaCertificateVerifyProc(
  trustedCertificates: readonly X509Certificate[],
  logger: CustomCaLogger,
): CertificateVerifyProc {
  const trustedFingerprints = new Set(
    trustedCertificates.map((certificate) => normalizeFingerprint(certificate.fingerprint256)),
  );

  return (request, callback) => {
    if (request.verificationResult === "OK") {
      callback(USE_CHROMIUM_DEFAULT_VERIFICATION);
      return;
    }

    if (
      certificateChainMatchesCustomCa(request.certificate, trustedFingerprints) ||
      certificateChainMatchesCustomCa(request.validatedCertificate, trustedFingerprints)
    ) {
      // renderer 的 Chromium 网络栈不会读取 NODE_EXTRA_CA_CERTS。
      // 自定义 CA 只能从设置页显式路径进入这里，命中链路后才放行，避免把所有证书错误都绕过。
      callback(ACCEPT_CERTIFICATE);
      return;
    }

    // 私有 CA 的服务器通常只发送叶子证书，Chromium 构建出的链里没有根证书，上面的指纹比对命中不了，
    // 内置浏览器因此仍报 ERR_CERT_AUTHORITY_INVALID，而同一根证书对 Node 请求（NODE_EXTRA_CA_CERTS）有效。
    // 这种情形改为核对链上证书是否由自定义 CA 签发；只处理“无法链到受信根”这一种错误，
    // 主机名不符、证书过期等错误仍交给 Chromium 默认校验。
    if (
      request.verificationResult === AUTHORITY_INVALID_RESULT &&
      certificateIssuedByCustomCa(request.certificate, trustedCertificates, logger)
    ) {
      callback(ACCEPT_CERTIFICATE);
      return;
    }

    callback(USE_CHROMIUM_DEFAULT_VERIFICATION);
  };
}

function readCustomCaCertificatesFromPem(pem: string): X509Certificate[] {
  const certBlocks =
    pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [];

  return certBlocks.map((block) => new X509Certificate(block));
}

function certificateChainMatchesCustomCa(
  certificate: CertificateLike,
  trustedFingerprints: ReadonlySet<string>,
): boolean {
  let current: CertificateLike | null | undefined = certificate;
  const seen = new Set<string>();

  for (let depth = 0; current && depth < MAX_CERTIFICATE_CHAIN_DEPTH; depth += 1) {
    const fingerprint = readCertificateFingerprint(current);
    if (fingerprint) {
      if (trustedFingerprints.has(fingerprint)) {
        return true;
      }
      if (seen.has(fingerprint)) {
        return false;
      }
      seen.add(fingerprint);
    }
    current = current.issuerCert;
  }
  return false;
}

/**
 * 判断服务器发送的证书链是否由自定义 CA 签发：叶子证书（或其后经链内证书逐级签发的上级）被某个自定义 CA
 * 实际签发时返回 true。链内每一级都必须真的签发了前一级，否则后面的证书与叶子无关，不能借它们放行。
 */
function certificateIssuedByCustomCa(
  certificate: CertificateLike,
  trustedCertificates: readonly X509Certificate[],
  logger: CustomCaLogger,
): boolean {
  const chain = readPresentedChain(certificate, logger);

  for (let index = 0; index < chain.length; index += 1) {
    const current = chain[index];
    if (!current) {
      return false;
    }
    if (trustedCertificates.some((trusted) => isIssuedBy(current, trusted))) {
      return true;
    }

    const parent = chain[index + 1];
    if (!parent || !isIssuedBy(current, parent)) {
      return false;
    }
  }
  return false;
}

/** 从叶子证书沿 `issuerCert` 取出服务器实际发送的链；遇到无法解析的证书就截断，并记录警告。 */
function readPresentedChain(
  certificate: CertificateLike,
  logger: CustomCaLogger,
): X509Certificate[] {
  const chain: X509Certificate[] = [];
  let current: CertificateLike | null | undefined = certificate;

  for (let depth = 0; current?.data && depth < MAX_CERTIFICATE_CHAIN_DEPTH; depth += 1) {
    try {
      chain.push(new X509Certificate(current.data));
    } catch (error) {
      logger.warn(
        "[desktop-network] failed to parse a presented certificate; chain truncated",
        error,
      );
      break;
    }
    current = current.issuerCert;
  }
  return chain;
}

/** 名称与密钥标识匹配，且签名能被签发者的公钥验证通过。 */
function isIssuedBy(certificate: X509Certificate, issuer: X509Certificate): boolean {
  return certificate.checkIssued(issuer) && certificate.verify(issuer.publicKey);
}

function readCertificateFingerprint(certificate: CertificateLike): string | undefined {
  if (certificate.data) {
    try {
      return normalizeFingerprint(new X509Certificate(certificate.data).fingerprint256);
    } catch {
      // Electron 也提供 fingerprint 字段；PEM 解析失败时退回该字段做兼容。
    }
  }
  return certificate.fingerprint ? normalizeFingerprint(certificate.fingerprint) : undefined;
}

function normalizeFingerprint(value: string): string {
  return value.replace(/[^a-f0-9]/gi, "").toLowerCase();
}
