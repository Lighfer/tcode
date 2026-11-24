import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  createCustomCaCertificateVerifyProc,
  createCustomCaCertificateVerifyProcFromFile,
  readCustomCaCertificatesFromPem,
} from "./customCaCertificateVerify.js";

interface ForgeAsn1Node {
  tagClass: number;
  type: number;
  constructed: boolean;
  value: unknown;
}

interface ForgeKeyPair {
  publicKey: unknown;
  privateKey: unknown;
}

interface ForgeCertificate {
  publicKey: unknown;
  serialNumber: string;
  validity: { notBefore: Date; notAfter: Date };
  subject: { attributes: unknown[] };
  setSubject(attrs: unknown[]): void;
  setIssuer(attrs: unknown[]): void;
  setExtensions(extensions: object[]): void;
  sign(key: unknown, md: unknown): void;
}

interface NodeForgeTestApi {
  pki: {
    rsa: { generateKeyPair(bits: number): ForgeKeyPair };
    createCertificate(): ForgeCertificate;
    certificateToPem(cert: ForgeCertificate): string;
  };
  md: { sha256: { create(): unknown } };
  asn1: {
    Class: { UNIVERSAL: number; CONTEXT_SPECIFIC: number };
    Type: { SEQUENCE: number };
    create(tagClass: number, type: number, constructed: boolean, value: unknown): ForgeAsn1Node;
    toDer(node: ForgeAsn1Node): { getBytes(): string };
  };
}

const require = createRequire(import.meta.url);
const forge = require("node-forge") as NodeForgeTestApi;

// 测试证书由 openssl 生成（EC P-256，有效期 100 年），只含公钥证书，不含任何私钥。
// 叶子证书的 SAN 为 127.0.0.1 与 localhost；链关系为：
//   根证书 -> 叶子证书
//   根证书 -> 中间证书 -> 叶子证书（经中间证书）
//   无关根证书 -> 无关叶子证书
const ROOT_CA_PEM = `-----BEGIN CERTIFICATE-----
MIIBoTCCAUegAwIBAgIURlOgCXp2xZiHYO9qGSNLnzXMzVIwCgYIKoZIzj0EAwIw
HTEbMBkGA1UEAwwSVENvZGUgVGVzdCBSb290IENBMCAXDTI2MTEwNzEyMjEzNloY
DzIxMjYxMDE0MTIyMTM2WjAdMRswGQYDVQQDDBJUQ29kZSBUZXN0IFJvb3QgQ0Ew
WTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAAS/E7e/4KvfwHwHMclWGgtl/kmULd0y
Y56I9OZ13GMylb83iyex5To6lRj6fZVivZiszXnOcNvrxwmwPZFozoY7o2MwYTAd
BgNVHQ4EFgQU4mk1pEfoZ5ug7FZzrpFViMH84mcwHwYDVR0jBBgwFoAU4mk1pEfo
Z5ug7FZzrpFViMH84mcwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8BAf8EBAMCAQYw
CgYIKoZIzj0EAwIDSAAwRQIgPImS8SgBcHoF7oYe7579LBUrXkfnN8dtkAD2wnM0
2AoCIQDL6p7qABinf25AG3J5HvY70xk5ndnDwOOOw0pk26G6bA==
-----END CERTIFICATE-----
`;

const LEAF_PEM = `-----BEGIN CERTIFICATE-----
MIIBnjCCAUSgAwIBAgIUAnl3b3NPVambg70sPx8JWlnF4cowCgYIKoZIzj0EAwIw
HTEbMBkGA1UEAwwSVENvZGUgVGVzdCBSb290IENBMCAXDTI2MTEwNzEyMjEzNloY
DzIxMjYxMDE0MTIyMTM2WjAUMRIwEAYDVQQDDAkxMjcuMC4wLjEwWTATBgcqhkjO
PQIBBggqhkjOPQMBBwNCAAR7hXc/Hef23heXbXagnVBADHb6Fcfkz93RaN8uKtG2
nx7P8mD/yNoTevRd0hQ0Led2GGzhDV99HnZnEezqxQOFo2kwZzAaBgNVHREEEzAR
hwR/AAABgglsb2NhbGhvc3QwCQYDVR0TBAIwADAdBgNVHQ4EFgQU5ySNjj7CDv8G
GvveT08sja/fJzcwHwYDVR0jBBgwFoAU4mk1pEfoZ5ug7FZzrpFViMH84mcwCgYI
KoZIzj0EAwIDSAAwRQIgHTtxPcSEHeZ9ySWPqhb4ZGA44CC8OicV21o47AkEMyEC
IQD+HsY6IQBJTMAEV+lStVR+FNKGBqCxbCjVFDQ5ONVHdw==
-----END CERTIFICATE-----
`;

const INTERMEDIATE_PEM = `-----BEGIN CERTIFICATE-----
MIIBqjCCAU+gAwIBAgIUAnl3b3NPVambg70sPx8JWlnF4cswCgYIKoZIzj0EAwIw
HTEbMBkGA1UEAwwSVENvZGUgVGVzdCBSb290IENBMCAXDTI2MTEwNzEyMjEzN1oY
DzIxMjYxMDE0MTIyMTM3WjAlMSMwIQYDVQQDDBpUQ29kZSBUZXN0IEludGVybWVk
aWF0ZSBDQTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABAaehjonso6TPkwUqL7D
pRWVU6UVHhueSxN26qhoWgz61vfFPxBP8D/S3I4gfDAVBtB5KomhozEoLmbnR89i
aoKjYzBhMA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMB0GA1UdDgQW
BBSx79HtCabI9oaWehIAQ3wXX5OtVjAfBgNVHSMEGDAWgBTiaTWkR+hnm6DsVnOu
kVWIwfziZzAKBggqhkjOPQQDAgNJADBGAiEAg7uy0rcDpvLK5YDwv9mY9JIgzCPh
ud2OOMXH3dukT9ICIQCCGdx+CqxaOSi0rRA4piDZkOW3gqZh4UgY/6vq+Lwvpw==
-----END CERTIFICATE-----
`;

const LEAF_VIA_INTERMEDIATE_PEM = `-----BEGIN CERTIFICATE-----
MIIBpTCCAUygAwIBAgIUNgW8iugkJOZfH/6yywLMKrkcwfwwCgYIKoZIzj0EAwIw
JTEjMCEGA1UEAwwaVENvZGUgVGVzdCBJbnRlcm1lZGlhdGUgQ0EwIBcNMjYxMTA3
MTIyMTM3WhgPMjEyNjEwMTQxMjIxMzdaMBQxEjAQBgNVBAMMCTEyNy4wLjAuMTBZ
MBMGByqGSM49AgEGCCqGSM49AwEHA0IABDmE3eyTqMeNpAWQUXGgOytuvJMCK8LI
VCYOLiuFejzfps+4trpk4qK5wp2Lw4XE5NabL0OhsFuVCwL7UZjzX+OjaTBnMBoG
A1UdEQQTMBGHBH8AAAGCCWxvY2FsaG9zdDAJBgNVHRMEAjAAMB0GA1UdDgQWBBTp
IgsKvAYuWdG+h18RKRkfmTUW/DAfBgNVHSMEGDAWgBSx79HtCabI9oaWehIAQ3wX
X5OtVjAKBggqhkjOPQQDAgNHADBEAiA5xWdWZuzuxCthIAJM6hSoIn1YvSEAgKr1
oYIE0eNsdAIgWd3iJqo8NPTbtJWJK7bsXJ3odBVoGHgFTodp/wIVobM=
-----END CERTIFICATE-----
`;

const OTHER_ROOT_CA_PEM = `-----BEGIN CERTIFICATE-----
MIIBqzCCAVOgAwIBAgIUVry/PjqLQuUOvwzpcAh3WMjzpsQwCgYIKoZIzj0EAwIw
IzEhMB8GA1UEAwwYVENvZGUgVGVzdCBPdGhlciBSb290IENBMCAXDTI2MTEwNzEy
MjEzN1oYDzIxMjYxMDE0MTIyMTM3WjAjMSEwHwYDVQQDDBhUQ29kZSBUZXN0IE90
aGVyIFJvb3QgQ0EwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAAQJtJAero8hdimb
AFYc7WY1TryJSzJtEtgR1cD7cZNZBioX1fDcR2egS/kZJKdYbPLaN+uDA2q5zSl+
7F92619xo2MwYTAdBgNVHQ4EFgQU0R2kU9/JPgcxT1Zhj5V2YI8kj/QwHwYDVR0j
BBgwFoAU0R2kU9/JPgcxT1Zhj5V2YI8kj/QwDwYDVR0TAQH/BAUwAwEB/zAOBgNV
HQ8BAf8EBAMCAQYwCgYIKoZIzj0EAwIDRgAwQwIgfeQwg+Mho4SS25PCn023qWL6
MsF8GeAt+WxTolmJF3ICHxidyjicTrAZq8Z2/mGV8XcyIWPZRb8QgeDnA8yicDc=
-----END CERTIFICATE-----
`;

const OTHER_LEAF_PEM = `-----BEGIN CERTIFICATE-----
MIIBpTCCAUqgAwIBAgIULT3lBohQZnqpTiNoMn9/J96eZfowCgYIKoZIzj0EAwIw
IzEhMB8GA1UEAwwYVENvZGUgVGVzdCBPdGhlciBSb290IENBMCAXDTI2MTEwNzEy
MjEzN1oYDzIxMjYxMDE0MTIyMTM3WjAUMRIwEAYDVQQDDAkxMjcuMC4wLjEwWTAT
BgcqhkjOPQIBBggqhkjOPQMBBwNCAASUNC8FuB97ec6URFaMzhZURzDFQyuhZSnX
pDqAqI7/+VqZD9S8Esh9HW5h6qZ13RVrG++mpjpW4U3zIY98V3I+o2kwZzAaBgNV
HREEEzARhwR/AAABgglsb2NhbGhvc3QwCQYDVR0TBAIwADAdBgNVHQ4EFgQUoMBR
aKPatfaYD/DTlvkzeBQ7b3AwHwYDVR0jBBgwFoAU0R2kU9/JPgcxT1Zhj5V2YI8k
j/QwCgYIKoZIzj0EAwIDSQAwRgIhAOJs4ISVf0kTXFVZtEymJi5SdZNUxIH6q6d5
xWPEcTwnAiEAze1HNbF7+ukC/8k/H48dVvioMOs7qAPN6h6PMI6YxDs=
-----END CERTIFICATE-----
`;

const USE_CHROMIUM_DEFAULT_VERIFICATION = -3;
const ACCEPT_CERTIFICATE = 0;
const AUTHORITY_INVALID = "net::ERR_CERT_AUTHORITY_INVALID";

type VerifyProc = NonNullable<
  Awaited<ReturnType<typeof createCustomCaCertificateVerifyProcFromFile>>
>;

interface FakeCertificate {
  data: string;
  issuerCert?: FakeCertificate | null;
}

const silentLogger = { warn: () => {} };

async function createProcWithRootCa(t: test.TestContext, caPem: string): Promise<VerifyProc> {
  const directory = await mkdtemp(join(tmpdir(), "tcode-custom-ca-"));
  t.after(() => rm(directory, { recursive: true, force: true }));

  const caPath = join(directory, "custom-ca.pem");
  await writeFile(caPath, caPem, "utf8");

  const proc = await createCustomCaCertificateVerifyProcFromFile(caPath, silentLogger);
  assert.ok(proc, "自定义根证书应生成校验过程");
  return proc;
}

function verify(
  proc: VerifyProc,
  request: {
    hostname?: string;
    errorCode?: number;
    verificationResult: string;
    certificate: FakeCertificate;
    validatedCertificate?: FakeCertificate;
  },
): Promise<number> {
  return new Promise((resolve) => {
    proc(
      {
        hostname: request.hostname ?? "127.0.0.1",
        validatedCertificate: request.certificate,
        ...request,
      } as never,
      (value: number) => {
        resolve(value);
      },
    );
  });
}

test("服务器只发送叶子证书时，由自定义根证书签发的叶子被放行", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = await verify(proc, {
    verificationResult: AUTHORITY_INVALID,
    certificate: { data: LEAF_PEM },
  });

  assert.equal(result, ACCEPT_CERTIFICATE);
});

test("服务器发送叶子与中间证书时，经中间证书链到自定义根证书的叶子被放行", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = await verify(proc, {
    verificationResult: AUTHORITY_INVALID,
    certificate: { data: LEAF_VIA_INTERMEDIATE_PEM, issuerCert: { data: INTERMEDIATE_PEM } },
  });

  assert.equal(result, ACCEPT_CERTIFICATE);
});

test("根证书出现在服务器发送的链里时仍然放行", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = await verify(proc, {
    verificationResult: AUTHORITY_INVALID,
    certificate: { data: LEAF_PEM, issuerCert: { data: ROOT_CA_PEM } },
  });

  assert.equal(result, ACCEPT_CERTIFICATE);
});

test("叶子由无关的根证书签发时交给 Chromium 默认校验", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = await verify(proc, {
    verificationResult: AUTHORITY_INVALID,
    certificate: { data: OTHER_LEAF_PEM, issuerCert: { data: OTHER_ROOT_CA_PEM } },
  });

  assert.equal(result, USE_CHROMIUM_DEFAULT_VERIFICATION);
});

test("服务器发送的上一级证书并未签发叶子时不放行", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = await verify(proc, {
    verificationResult: AUTHORITY_INVALID,
    certificate: { data: LEAF_VIA_INTERMEDIATE_PEM, issuerCert: { data: OTHER_ROOT_CA_PEM } },
  });

  assert.equal(result, USE_CHROMIUM_DEFAULT_VERIFICATION);
});

test("Chromium 已判定通过时不介入", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = await verify(proc, { verificationResult: "OK", certificate: { data: LEAF_PEM } });

  assert.equal(result, USE_CHROMIUM_DEFAULT_VERIFICATION);
});

test("主机名不符、过期等其它错误不因签发关系被放行", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  for (const verificationResult of [
    "net::ERR_CERT_COMMON_NAME_INVALID",
    "net::ERR_CERT_DATE_INVALID",
    "net::ERR_CERT_REVOKED",
  ]) {
    const result = await verify(proc, { verificationResult, certificate: { data: LEAF_PEM } });

    assert.equal(result, USE_CHROMIUM_DEFAULT_VERIFICATION, verificationResult);
  }
});

test("主机名不匹配时即使签发链正确也不放行", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = await verify(proc, {
    hostname: "wrong.example.invalid",
    errorCode: -202,
    verificationResult: AUTHORITY_INVALID,
    certificate: { data: LEAF_PEM },
  });

  assert.equal(result, USE_CHROMIUM_DEFAULT_VERIFICATION);
});

test("路径为空、文件缺失或不含证书时不生成校验过程，并记录原因", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "tcode-custom-ca-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const warnings: string[] = [];
  const logger = { warn: (message: unknown) => warnings.push(String(message)) };
  const emptyPath = join(directory, "empty.pem");
  await writeFile(emptyPath, "not a certificate\n", "utf8");

  assert.equal(await createCustomCaCertificateVerifyProcFromFile(undefined, logger), null);
  assert.equal(await createCustomCaCertificateVerifyProcFromFile("   ", logger), null);
  assert.equal(await createCustomCaCertificateVerifyProcFromFile(emptyPath, logger), null);
  assert.equal(
    await createCustomCaCertificateVerifyProcFromFile(join(directory, "missing.pem"), logger),
    null,
  );

  assert.equal(warnings.length, 2);
  assert.match(warnings[0] ?? "", /contains no certificates/);
  assert.match(warnings[1] ?? "", /failed to load custom CA file/);
});

test("NameConstraints、KeyUsage、EKU、RSA 强度、未知关键扩展与单自签证书精确匹配校验", async () => {
  const keys = Array.from({ length: 3 }, () => forge.pki.rsa.generateKeyPair(2048));
  const weakKey = forge.pki.rsa.generateKeyPair(1024);
  let serial = 5000;
  const toPem = forge.pki.certificateToPem;
  const asn = forge.asn1;
  const seq = (children: ForgeAsn1Node[]) =>
    asn.create(asn.Class.UNIVERSAL, asn.Type.SEQUENCE, true, children);

  const signCert = (
    cn: string,
    key: ForgeKeyPair,
    issuer: ForgeCertificate | null,
    signer: ForgeKeyPair,
    extensions: object[],
    ca = false,
  ) => {
    const cert = forge.pki.createCertificate();
    cert.publicKey = key.publicKey;
    cert.serialNumber = (++serial).toString(16);
    cert.validity.notBefore = new Date(Date.now() - 86400_000);
    cert.validity.notAfter = new Date(Date.now() + 86400_000);
    cert.setSubject([{ name: "commonName", value: cn }]);
    cert.setIssuer(issuer?.subject.attributes ?? cert.subject.attributes);
    cert.setExtensions([{ name: "basicConstraints", critical: true, cA: ca }, ...extensions]);
    cert.sign(signer.privateKey, forge.md.sha256.create());
    return cert;
  };

  const makeConstraint = (
    permitted: Array<[number, string]>,
    excluded: Array<[number, string]> = [],
  ) => {
    const subtree = ([type, value]: [number, string]) =>
      seq([asn.create(asn.Class.CONTEXT_SPECIFIC, type, false, value)]);
    return {
      id: "2.5.29.30",
      critical: true,
      value: asn
        .toDer(
          seq([
            ...(permitted.length
              ? [asn.create(asn.Class.CONTEXT_SPECIFIC, 0, true, permitted.map(subtree))]
              : []),
            ...(excluded.length
              ? [asn.create(asn.Class.CONTEXT_SPECIFIC, 1, true, excluded.map(subtree))]
              : []),
          ]),
        )
        .getBytes(),
    };
  };

  const caUsage = { name: "keyUsage", critical: true, keyCertSign: true };
  const root = signCert("Root", keys[0]!, null, keys[0]!, [caUsage], true);

  // 允许的子域限制
  const allowedInter = signCert(
    "Allowed Inter",
    keys[1]!,
    root,
    keys[0]!,
    [caUsage, makeConstraint([[2, ".allowed.invalid"]], [[2, "blocked.allowed.invalid"]])],
    true,
  );
  const allowedLeaf = signCert("api.allowed.invalid", keys[2]!, allowedInter, keys[1]!, [
    { name: "keyUsage", critical: true, digitalSignature: true },
    { name: "subjectAltName", altNames: [{ type: 2, value: "api.allowed.invalid" }] },
    { name: "extKeyUsage", serverAuth: true },
  ]);
  const excludedLeaf = signCert("blocked.allowed.invalid", keys[2]!, allowedInter, keys[1]!, [
    { name: "keyUsage", critical: true, digitalSignature: true },
    { name: "subjectAltName", altNames: [{ type: 2, value: "blocked.allowed.invalid" }] },
    { name: "extKeyUsage", serverAuth: true },
  ]);
  const outsideLeaf = signCert("evil.other.invalid", keys[2]!, allowedInter, keys[1]!, [
    { name: "keyUsage", critical: true, digitalSignature: true },
    { name: "subjectAltName", altNames: [{ type: 2, value: "evil.other.invalid" }] },
    { name: "extKeyUsage", serverAuth: true },
  ]);

  // 自签名叶证书与各类安全缺陷
  const selfSignedOk = signCert("127.0.0.1", keys[0]!, null, keys[0]!, [
    { name: "keyUsage", critical: true, digitalSignature: true },
    { name: "subjectAltName", altNames: [{ type: 7, ip: "127.0.0.1" }] },
    { name: "extKeyUsage", serverAuth: true },
  ]);
  const selfSignedClientOnly = signCert("127.0.0.1", keys[0]!, null, keys[0]!, [
    { name: "keyUsage", critical: true, digitalSignature: true },
    { name: "subjectAltName", altNames: [{ type: 7, ip: "127.0.0.1" }] },
    { name: "extKeyUsage", clientAuth: true },
  ]);
  const selfSignedWeakRsa = signCert("127.0.0.1", weakKey, null, weakKey, [
    { name: "keyUsage", critical: true, digitalSignature: true },
    { name: "subjectAltName", altNames: [{ type: 7, ip: "127.0.0.1" }] },
    { name: "extKeyUsage", serverAuth: true },
  ]);
  const selfSignedUnknownCritical = signCert("127.0.0.1", keys[0]!, null, keys[0]!, [
    { name: "keyUsage", critical: true, digitalSignature: true },
    { name: "subjectAltName", altNames: [{ type: 7, ip: "127.0.0.1" }] },
    { id: "1.2.3.4.5.6.7.8.1", critical: true, value: asn.toDer(seq([])).getBytes() },
  ]);
  const crlOnlyCa = signCert(
    "CRL Only CA",
    keys[1]!,
    root,
    keys[0]!,
    [{ name: "keyUsage", critical: true, cRLSign: true }],
    true,
  );
  const leafUnderCrlOnly = signCert("leaf.crl.invalid", keys[2]!, crlOnlyCa, keys[1]!, [
    { name: "keyUsage", critical: true, digitalSignature: true },
    { name: "subjectAltName", altNames: [{ type: 2, value: "leaf.crl.invalid" }] },
  ]);

  const pemBundle = [
    toPem(root),
    toPem(selfSignedOk),
    toPem(selfSignedClientOnly),
    toPem(selfSignedWeakRsa),
    toPem(selfSignedUnknownCritical),
  ].join("\n");
  const proc = createCustomCaCertificateVerifyProc(readCustomCaCertificatesFromPem(pemBundle));
  assert.ok(proc);

  assert.equal(
    await verify(proc, {
      hostname: "api.allowed.invalid",
      errorCode: -202,
      verificationResult: AUTHORITY_INVALID,
      certificate: { data: toPem(allowedLeaf), issuerCert: { data: toPem(allowedInter) } },
    }),
    ACCEPT_CERTIFICATE,
  );
  assert.equal(
    await verify(proc, {
      hostname: "blocked.allowed.invalid",
      errorCode: -202,
      verificationResult: AUTHORITY_INVALID,
      certificate: { data: toPem(excludedLeaf), issuerCert: { data: toPem(allowedInter) } },
    }),
    USE_CHROMIUM_DEFAULT_VERIFICATION,
  );
  assert.equal(
    await verify(proc, {
      hostname: "evil.other.invalid",
      errorCode: -202,
      verificationResult: AUTHORITY_INVALID,
      certificate: { data: toPem(outsideLeaf), issuerCert: { data: toPem(allowedInter) } },
    }),
    USE_CHROMIUM_DEFAULT_VERIFICATION,
  );
  assert.equal(
    await verify(proc, {
      hostname: "127.0.0.1",
      errorCode: -202,
      verificationResult: AUTHORITY_INVALID,
      certificate: { data: toPem(selfSignedOk) },
    }),
    ACCEPT_CERTIFICATE,
  );
  assert.equal(
    await verify(proc, {
      hostname: "127.0.0.1",
      errorCode: -202,
      verificationResult: AUTHORITY_INVALID,
      certificate: { data: toPem(selfSignedClientOnly) },
    }),
    USE_CHROMIUM_DEFAULT_VERIFICATION,
  );
  assert.equal(
    await verify(proc, {
      hostname: "127.0.0.1",
      errorCode: -202,
      verificationResult: AUTHORITY_INVALID,
      certificate: { data: toPem(selfSignedWeakRsa) },
    }),
    USE_CHROMIUM_DEFAULT_VERIFICATION,
  );
  assert.equal(
    await verify(proc, {
      hostname: "127.0.0.1",
      errorCode: -202,
      verificationResult: AUTHORITY_INVALID,
      certificate: { data: toPem(selfSignedUnknownCritical) },
    }),
    USE_CHROMIUM_DEFAULT_VERIFICATION,
  );
  assert.equal(
    await verify(proc, {
      hostname: "leaf.crl.invalid",
      errorCode: -202,
      verificationResult: AUTHORITY_INVALID,
      certificate: { data: toPem(leafUnderCrlOnly), issuerCert: { data: toPem(crlOnlyCa) } },
    }),
    USE_CHROMIUM_DEFAULT_VERIFICATION,
  );

  // 通配符 SAN 正反例：合法左端通配符应通过 NameConstraints，但不能绕过 excludedSubtrees 或伪装多级/前缀通配符。
  const wildcardPermittedInter = signCert(
    "Wildcard Permitted Inter",
    keys[1]!,
    root,
    keys[0]!,
    [caUsage, makeConstraint([[2, ".allowed.invalid"]], [[2, "blocked.sub.allowed.invalid"]])],
    true,
  );
  const wildcardLeafAllowed = signCert(
    "*.allowed.invalid",
    keys[2]!,
    wildcardPermittedInter,
    keys[1]!,
    [
      { name: "keyUsage", critical: true, digitalSignature: true },
      { name: "subjectAltName", altNames: [{ type: 2, value: "*.allowed.invalid" }] },
      { name: "extKeyUsage", serverAuth: true },
    ],
  );
  assert.equal(
    await verify(proc, {
      hostname: "api.allowed.invalid",
      errorCode: -202,
      verificationResult: AUTHORITY_INVALID,
      certificate: {
        data: toPem(wildcardLeafAllowed),
        issuerCert: { data: toPem(wildcardPermittedInter) },
      },
    }),
    ACCEPT_CERTIFICATE,
  );

  // 无前导点的 permittedSubtrees（allowed.invalid）同样允许 *.allowed.invalid。
  const domainPermittedInter = signCert(
    "Domain Permitted Inter",
    keys[1]!,
    root,
    keys[0]!,
    [caUsage, makeConstraint([[2, "allowed.invalid"]])],
    true,
  );
  const wildcardLeafDomain = signCert(
    "*.allowed.invalid",
    keys[2]!,
    domainPermittedInter,
    keys[1]!,
    [
      { name: "keyUsage", critical: true, digitalSignature: true },
      { name: "subjectAltName", altNames: [{ type: 2, value: "*.allowed.invalid" }] },
      { name: "extKeyUsage", serverAuth: true },
    ],
  );
  assert.equal(
    await verify(proc, {
      hostname: "service.allowed.invalid",
      errorCode: -202,
      verificationResult: AUTHORITY_INVALID,
      certificate: {
        data: toPem(wildcardLeafDomain),
        issuerCert: { data: toPem(domainPermittedInter) },
      },
    }),
    ACCEPT_CERTIFICATE,
  );

  // 反例 1：allowedInter 含 excludedSubtrees: ["blocked.allowed.invalid"]，
  // 通配符叶证书 *.allowed.invalid 覆盖该被排除的单标签主机名，必须整链拒绝，即使访问的是 api.allowed.invalid。
  const wildcardBypassExcluded = signCert("*.allowed.invalid", keys[2]!, allowedInter, keys[1]!, [
    { name: "keyUsage", critical: true, digitalSignature: true },
    { name: "subjectAltName", altNames: [{ type: 2, value: "*.allowed.invalid" }] },
    { name: "extKeyUsage", serverAuth: true },
  ]);
  assert.equal(
    await verify(proc, {
      hostname: "api.allowed.invalid",
      errorCode: -202,
      verificationResult: AUTHORITY_INVALID,
      certificate: {
        data: toPem(wildcardBypassExcluded),
        issuerCert: { data: toPem(allowedInter) },
      },
    }),
    USE_CHROMIUM_DEFAULT_VERIFICATION,
  );

  // 反例 2：permittedSubtrees 为 ["api.allowed.invalid"] 时，*.allowed.invalid 超出允许子树范围。
  const narrowInter = signCert(
    "Narrow Permitted Inter",
    keys[1]!,
    root,
    keys[0]!,
    [caUsage, makeConstraint([[2, "api.allowed.invalid"]])],
    true,
  );
  const wildcardOutsidePermitted = signCert("*.allowed.invalid", keys[2]!, narrowInter, keys[1]!, [
    { name: "keyUsage", critical: true, digitalSignature: true },
    { name: "subjectAltName", altNames: [{ type: 2, value: "*.allowed.invalid" }] },
    { name: "extKeyUsage", serverAuth: true },
  ]);
  assert.equal(
    await verify(proc, {
      hostname: "api.allowed.invalid",
      errorCode: -202,
      verificationResult: AUTHORITY_INVALID,
      certificate: {
        data: toPem(wildcardOutsidePermitted),
        issuerCert: { data: toPem(narrowInter) },
      },
    }),
    USE_CHROMIUM_DEFAULT_VERIFICATION,
  );

  // 反例 3：非法多级通配符或局部通配符（如 *.*.allowed.invalid、a*.allowed.invalid）一律拒绝。
  for (const invalidWildcard of ["*.*.allowed.invalid", "a*.allowed.invalid"]) {
    const invalidWildcardLeaf = signCert(
      "api.allowed.invalid",
      keys[2]!,
      wildcardPermittedInter,
      keys[1]!,
      [
        { name: "keyUsage", critical: true, digitalSignature: true },
        {
          name: "subjectAltName",
          altNames: [
            { type: 2, value: "api.allowed.invalid" },
            { type: 2, value: invalidWildcard },
          ],
        },
        { name: "extKeyUsage", serverAuth: true },
      ],
    );
    assert.equal(
      await verify(proc, {
        hostname: "api.allowed.invalid",
        errorCode: -202,
        verificationResult: AUTHORITY_INVALID,
        certificate: {
          data: toPem(invalidWildcardLeaf),
          issuerCert: { data: toPem(wildcardPermittedInter) },
        },
      }),
      USE_CHROMIUM_DEFAULT_VERIFICATION,
      invalidWildcard,
    );
  }
});
