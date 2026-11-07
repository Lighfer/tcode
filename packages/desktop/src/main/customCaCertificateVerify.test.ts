import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createCustomCaCertificateVerifyProcFromFile } from "./customCaCertificateVerify.js";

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
    verificationResult: string;
    certificate: FakeCertificate;
    validatedCertificate?: FakeCertificate;
  },
): number {
  let result: number | undefined;
  proc({ validatedCertificate: request.certificate, ...request } as never, (value: number) => {
    result = value;
  });
  assert.notEqual(result, undefined, "校验过程必须同步给出结果");
  return result as number;
}

test("服务器只发送叶子证书时，由自定义根证书签发的叶子被放行", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = verify(proc, {
    verificationResult: AUTHORITY_INVALID,
    certificate: { data: LEAF_PEM },
  });

  assert.equal(result, ACCEPT_CERTIFICATE);
});

test("服务器发送叶子与中间证书时，经中间证书链到自定义根证书的叶子被放行", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = verify(proc, {
    verificationResult: AUTHORITY_INVALID,
    certificate: { data: LEAF_VIA_INTERMEDIATE_PEM, issuerCert: { data: INTERMEDIATE_PEM } },
  });

  assert.equal(result, ACCEPT_CERTIFICATE);
});

test("根证书出现在服务器发送的链里时仍然放行", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = verify(proc, {
    verificationResult: AUTHORITY_INVALID,
    certificate: { data: LEAF_PEM, issuerCert: { data: ROOT_CA_PEM } },
  });

  assert.equal(result, ACCEPT_CERTIFICATE);
});

test("叶子由无关的根证书签发时交给 Chromium 默认校验", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = verify(proc, {
    verificationResult: AUTHORITY_INVALID,
    certificate: { data: OTHER_LEAF_PEM, issuerCert: { data: OTHER_ROOT_CA_PEM } },
  });

  assert.equal(result, USE_CHROMIUM_DEFAULT_VERIFICATION);
});

test("服务器发送的上一级证书并未签发叶子时不放行", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = verify(proc, {
    verificationResult: AUTHORITY_INVALID,
    certificate: { data: LEAF_VIA_INTERMEDIATE_PEM, issuerCert: { data: OTHER_ROOT_CA_PEM } },
  });

  assert.equal(result, USE_CHROMIUM_DEFAULT_VERIFICATION);
});

test("Chromium 已判定通过时不介入", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  const result = verify(proc, { verificationResult: "OK", certificate: { data: LEAF_PEM } });

  assert.equal(result, USE_CHROMIUM_DEFAULT_VERIFICATION);
});

test("主机名不符、过期等其它错误不因签发关系被放行", async (t) => {
  const proc = await createProcWithRootCa(t, ROOT_CA_PEM);

  for (const verificationResult of [
    "net::ERR_CERT_COMMON_NAME_INVALID",
    "net::ERR_CERT_DATE_INVALID",
    "net::ERR_CERT_REVOKED",
  ]) {
    const result = verify(proc, { verificationResult, certificate: { data: LEAF_PEM } });

    assert.equal(result, USE_CHROMIUM_DEFAULT_VERIFICATION, verificationResult);
  }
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
