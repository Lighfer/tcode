/** 自动完成只是欢迎页便利行为；持续下发不以这个条件为前提。 */
export function resolveManagedLoginProvider(
  providers: readonly {
    readonly providerId: string;
    readonly managedBy?: "hub";
    readonly executable: boolean;
  }[],
): string | undefined {
  if (providers.some((provider) => provider.managedBy !== "hub" && provider.executable))
    return undefined;
  return providers.find((provider) => provider.managedBy === "hub" && provider.executable)
    ?.providerId;
}
