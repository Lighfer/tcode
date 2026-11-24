export interface WindowsAuthenticodeSignatureDeps {
  execFileImpl?: (
    file: string,
    args: readonly string[],
    options: { encoding?: string | null; timeout?: number; windowsHide?: boolean },
    callback: (error: Error | null, stdout: string, stderr: string) => void,
  ) => unknown;
}

export function escapePowerShellLiteral(value: string): string;
export function createEncodedPowerShellArgs(script: string, values?: readonly string[]): string[];
export function createWindowsPowerShellSecurityArgs(
  script: string,
  values?: readonly string[],
): string[];
export function readWindowsAuthenticodeSignature(
  filePath: string,
  deps?: WindowsAuthenticodeSignatureDeps,
): Promise<{
  status: number;
  subject?: string | null;
}>;
export function verifyWindowsAuthenticodeSignature(
  filePath: string,
  deps?: WindowsAuthenticodeSignatureDeps,
): Promise<string | null>;
