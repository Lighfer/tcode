interface EnableOverride {
  enable?: boolean;
}

export function collectDisabledPaths(
  overrides: Record<string, EnableOverride> | undefined,
): string[] {
  if (!overrides) return [];
  return Object.entries(overrides)
    .filter(([, value]) => value?.enable === false)
    .map(([path]) => path);
}

/** 从同一配置读取显式启用，供新办公路径覆盖旧聚合路径禁用；不产生迁移状态。 */
export function collectEnabledPaths(
  overrides: Record<string, EnableOverride> | undefined,
): string[] {
  return Object.entries(overrides ?? {})
    .filter(([, value]) => value?.enable === true)
    .map(([path]) => path);
}
