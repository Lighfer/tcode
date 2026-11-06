/** 用户 AGENTS.md 的 UTF-8 字节上限；设置保存与 CLI 读取必须使用同一值。 */
export const USER_INSTRUCTIONS_MAX_BYTES = 100 * 1024;

/** 保存用户指令超过字节上限时的稳定业务错误码。 */
export const USER_INSTRUCTIONS_TOO_LARGE_ERROR_CODE = "user_instructions_too_large";
