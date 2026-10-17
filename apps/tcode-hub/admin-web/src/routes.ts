export const ROUTE_IDS = [
  "overview",
  "config",
  "scenes",
  "presets",
  "plugins",
  "skills",
  "shares",
  "updates",
  "terminals",
  "usage",
  "messages",
] as const;

export type RouteId = (typeof ROUTE_IDS)[number];

const BASE_PATH = "/admin";

export function routeToPath(id: RouteId): string {
  return id === "overview" ? BASE_PATH : `${BASE_PATH}/${id}`;
}

/** 无法识别的路径回到概览；Hub 对 /admin 下不含扩展名的路径都返回同一个页面，由这里决定展示内容。 */
export function pathToRoute(pathname: string): RouteId {
  const segment = pathname.replace(/^\/admin\/?/, "").replace(/\/+$/, "");
  return ROUTE_IDS.find((id) => id === segment) ?? "overview";
}
