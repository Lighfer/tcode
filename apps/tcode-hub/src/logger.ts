function timestamp(): string {
  return new Date().toISOString();
}

export function logInfo(message: string): void {
  console.log(`${timestamp()} [信息] ${message}`);
}

export function logError(message: string, error?: unknown): void {
  const detail = error instanceof Error ? ` ${error.stack ?? error.message}` : "";
  console.error(`${timestamp()} [错误] ${message}${detail}`);
}
