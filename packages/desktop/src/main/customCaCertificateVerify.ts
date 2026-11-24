import { X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import { checkServerIdentity } from "node:tls";
import type { Session } from "electron";
import {
  AlgorithmIdentifier,
  AuthorityKeyIdentifier,
  Certificate,
  CertificateChainValidationEngine,
  CryptoEngine,
  RSASSAPSSParams,
} from "pkijs";
import { verifyPathNameConstraints } from "./customCaNameConstraints.js";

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
const CERT_AUTHORITY_INVALID = -202;
const AUTHORITY_INVALID_RESULT = "net::ERR_CERT_AUTHORITY_INVALID";
const SERVER_AUTH_OID = "1.3.6.1.5.5.7.3.1";
const ANY_EXTENDED_KEY_USAGE_OID = "2.5.29.37.0";

// 仅接受链验证器、域名验证和下方用途检查真正处理的 critical 扩展；能解析不等于支持其语义。
const SUPPORTED_CRITICAL_CERTIFICATE_EXTENSIONS = new Set([
  "2.5.29.14", // subjectKeyIdentifier
  "2.5.29.15", // keyUsage
  "2.5.29.17", // subjectAltName
  "2.5.29.19", // basicConstraints
  "2.5.29.30", // nameConstraints
  "2.5.29.32", // certificatePolicies
  "2.5.29.33", // policyMappings
  "2.5.29.35", // authorityKeyIdentifier
  "2.5.29.36", // policyConstraints
  "2.5.29.37", // extKeyUsage
  "2.5.29.54", // inhibitAnyPolicy
]);

const WEAK_SIGNATURE_OIDS = new Set([
  "1.2.840.113549.1.1.4",
  "1.2.840.113549.1.1.5",
  "1.2.840.10040.4.3",
  "1.2.840.10045.4.1",
]);

const STRONG_PSS_DIGESTS = new Set([
  "2.16.840.1.101.3.4.2.4",
  "2.16.840.1.101.3.4.2.1",
  "2.16.840.1.101.3.4.2.2",
  "2.16.840.1.101.3.4.2.3",
]);

const certificateCrypto = new CryptoEngine({ name: "node", crypto: globalThis.crypto });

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
    return createCustomCaCertificateVerifyProc(trustedCertificates);
  } catch (error) {
    logger.warn(`[desktop-network] failed to load custom CA file: ${trimmed}`, error);
    return null;
  }
}

export function readCustomCaCertificatesFromPem(pem: string): X509Certificate[] {
  const certBlocks =
    pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [];
  return certBlocks.map((block) => new X509Certificate(block));
}

export function createCustomCaCertificateVerifyProc(
  trustedCertificates: readonly X509Certificate[],
): CertificateVerifyProc | null {
  if (trustedCertificates.length === 0) return null;
  const trustedCerts = trustedCertificates.map((cert) => Certificate.fromBER(cert.raw));
  // fullchain 可包含服务端叶证书；常规建链只使用具备 CA 签发资格的锚，避免叶证书抢先命中。
  // 自签名服务证书仍从完整配置集逐字匹配，不以 CA 资格取消用户的显式信任。
  const trustedAuthorities = trustedCerts.filter((_, index) => trustedCertificates[index]!.ca);

  return (request, callback) => {
    const isAuthorityInvalid =
      request.errorCode === CERT_AUTHORITY_INVALID ||
      (request.errorCode === undefined && request.verificationResult === AUTHORITY_INVALID_RESULT);
    if (!isAuthorityInvalid) {
      callback(USE_CHROMIUM_DEFAULT_VERIFICATION);
      return;
    }

    void verifyCustomCaChain(
      request.hostname,
      request.certificate,
      trustedCerts,
      trustedAuthorities,
    )
      .then((valid) => callback(valid ? ACCEPT_CERTIFICATE : USE_CHROMIUM_DEFAULT_VERIFICATION))
      .catch(() => callback(USE_CHROMIUM_DEFAULT_VERIFICATION));
  };
}

function validateCertificateKeyUsage(cert: Certificate, index: number): boolean {
  const usage = cert.extensions?.find((extension) => extension.extnID === "2.5.29.15");
  if (!usage) return true;
  const tag = usage.parsedValue?.idBlock;
  if (tag?.tagClass !== 1 || tag.tagNumber !== 3 || tag.isConstructed) return false;
  const bits: Uint8Array | undefined = usage.parsedValue?.valueBlock?.valueHexView;
  const unused: number | undefined = usage.parsedValue?.valueBlock?.unusedBits;
  if (
    !bits?.length ||
    bits.length > 2 ||
    unused === undefined ||
    unused < 0 ||
    unused > 7 ||
    (bits.at(-1)! & ((1 << unused) - 1)) !== 0 ||
    (bits.length === 2 && (bits[1]! & 0x7f) !== 0) ||
    (bits[0] === 0 && (bits[1] ?? 0) === 0) ||
    (((bits[0]! & 0x01) !== 0 || ((bits[1] ?? 0) & 0x80) !== 0) && (bits[0]! & 0x08) === 0)
  ) {
    return false;
  }
  if (index === 0 && (bits[0]! & 0x80) === 0) return false;
  if (index > 0 && (bits[0]! & 0x04) === 0) return false;
  const isCa = cert.extensions?.find((extension) => extension.extnID === "2.5.29.19")?.parsedValue
    ?.cA;
  return (bits[0]! & 0x04) === 0 || isCa === true;
}

function validateCertificateStrengthAndPurposes(
  cert: Certificate,
  index: number,
  verifiedPath: readonly Certificate[],
): boolean {
  if (
    cert.extensions?.some(
      (extension) =>
        extension.critical &&
        (!SUPPORTED_CRITICAL_CERTIFICATE_EXTENSIONS.has(extension.extnID) ||
          !extension.parsedValue ||
          "parsingError" in extension.parsedValue),
    )
  ) {
    return false;
  }
  if (!validateCertificateKeyUsage(cert, index)) return false;
  if (WEAK_SIGNATURE_OIDS.has(cert.signatureAlgorithm.algorithmId)) return false;
  if (cert.signatureAlgorithm.algorithmId === "1.2.840.113549.1.1.10") {
    const params = cert.signatureAlgorithm.algorithmParams;
    const pss = new RSASSAPSSParams(params ? { schema: params } : {});
    if (
      !STRONG_PSS_DIGESTS.has(pss.hashAlgorithm.algorithmId) ||
      pss.maskGenAlgorithm.algorithmId !== "1.2.840.113549.1.1.8" ||
      !pss.maskGenAlgorithm.algorithmParams
    ) {
      return false;
    }
    const maskDigest = new AlgorithmIdentifier({ schema: pss.maskGenAlgorithm.algorithmParams });
    if (!STRONG_PSS_DIGESTS.has(maskDigest.algorithmId)) return false;
  }
  const key = new X509Certificate(Buffer.from(cert.toSchema().toBER(false))).publicKey;
  if (
    (key.asymmetricKeyType === "rsa" || key.asymmetricKeyType === "rsa-pss") &&
    (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
  ) {
    return false;
  }
  const eku = cert.extensions?.find((extension) => extension.extnID === "2.5.29.37")?.parsedValue;
  if (
    eku &&
    !eku.keyPurposes.includes(SERVER_AUTH_OID) &&
    !eku.keyPurposes.includes(ANY_EXTENDED_KEY_USAGE_OID)
  ) {
    return false;
  }
  const basic = cert.extensions?.find((extension) => extension.extnID === "2.5.29.19")?.parsedValue;
  if (typeof basic?.pathLenConstraint === "number") {
    const intermediateCount = verifiedPath
      .slice(1, index)
      .filter((child) => !child.subject.isEqual(child.issuer)).length;
    if (intermediateCount > basic.pathLenConstraint) return false;
  }
  return true;
}

async function verifyCustomCaChain(
  hostname: string,
  certificate: CertificateLike,
  trustedCerts: Certificate[],
  trustedAuthorities: Certificate[],
): Promise<boolean> {
  if (!hostname?.trim()) return false;
  const chain: X509Certificate[] = [];
  const seen = new Set<string>();
  let current: CertificateLike | null | undefined = certificate;
  while (current && chain.length < MAX_CERTIFICATE_CHAIN_DEPTH) {
    if (!current.data) return false;
    const parsed = new X509Certificate(current.data);
    if (seen.has(parsed.fingerprint256)) break;
    seen.add(parsed.fingerprint256);
    chain.push(parsed);
    current = current.issuerCert;
  }
  const leaf = chain[0];
  if (!leaf || checkServerIdentity(hostname, leaf.toLegacyObject())) return false;
  const certs = chain.reverse().map((cert) => Certificate.fromBER(cert.raw));
  const endEntity = certs.at(-1)!;

  const engine = new CertificateChainValidationEngine({ certs, trustedCerts: trustedAuthorities });
  engine.findIssuer = async (cert, validation, crypto) => {
    const index = certs.indexOf(cert);
    const authority = cert.extensions?.find(
      (extension) => extension.extnID === "2.5.29.35",
    )?.parsedValue;
    let issuers: Certificate[];
    if (
      authority instanceof AuthorityKeyIdentifier &&
      !authority.keyIdentifier &&
      authority.authorityCertIssuer
    ) {
      // PKIjs 将 GeneralName[] 误作单个 DN；issuer/serial 指向签发者证书的 issuer。
      issuers = [];
      for (const candidate of [...trustedAuthorities, ...certs.slice(0, index)]) {
        if (
          !cert.issuer.isEqual(candidate.subject) ||
          !authority.authorityCertSerialNumber?.isEqual(candidate.serialNumber)
        ) {
          continue;
        }
        if (
          !authority.authorityCertIssuer.some(
            (name) => name.type === 4 && candidate.issuer.isEqual(name.value),
          )
        ) {
          continue;
        }
        if (await cert.verify(candidate, crypto)) issuers.push(candidate);
      }
    } else {
      issuers = await validation.defaultFindIssuer(cert, validation, crypto);
    }
    return issuers.filter(
      (issuer) =>
        trustedAuthorities.includes(issuer) ||
        (certs.indexOf(issuer) >= 0 && certs.indexOf(issuer) < index),
    );
  };

  const result = await engine.verify({}, certificateCrypto);
  let verifiedPath = result.certificatePath;
  if (!result.result) {
    if (certs.length !== 1) return false;
    // 仅对用户逐字配置的自签名服务证书补充单证书信任；仍必须通过下方的叶证书强度和用途约束。
    const anchor = trustedCerts.find((cert) =>
      Buffer.from(cert.toSchema().toBER(false)).equals(leaf.raw),
    );
    const now = Date.now();
    if (
      !anchor ||
      !endEntity.subject.isEqual(endEntity.issuer) ||
      !leaf.verify(leaf.publicKey) ||
      now < anchor.notBefore.value.getTime() ||
      now > anchor.notAfter.value.getTime()
    ) {
      return false;
    }
    verifiedPath = [endEntity];
  }
  if (!verifiedPath || !verifyPathNameConstraints(verifiedPath, hostname)) return false;
  return verifiedPath.every((cert, index) =>
    validateCertificateStrengthAndPurposes(cert, index, verifiedPath),
  );
}
