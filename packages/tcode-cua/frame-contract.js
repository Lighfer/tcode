// 原版截图完整性标记属于 SDK/运行时契约，保留原值及校验语义。
export const OFFICIAL_CUA_FRAME_INTEGRITY_META_KEY = "zcode.cua/official-frame-integrity-v1";
export const OFFICIAL_CUA_FRAME_MODEL_CONTENT_PROTECTION = "official_cua_frame_v1";
export const OFFICIAL_CUA_IMAGE_INLINE_BASE64_BYTES = 200 * 1024;
export {
  isOfficialCuaImageRefText,
  containsOfficialCuaImageRefCredentialText,
  containsImageRefAuthority,
  parseOfficialCuaImageRef,
  readRasterEnvelopeIdentity,
  preserveOfficialCuaFrameResult,
  attestOfficialCuaFrameContent,
  findOfficialCuaFrameContentPair,
} from "./vendor/frames/original-0-zcode.mjs";
