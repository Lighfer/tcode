import { useCallback, useEffect, useState } from "react";
import { pathToRoute, routeToPath, type RouteId } from "../routes.js";

/** 基于 History API 的单层路由：页面切换不刷新，浏览器前进后退与刷新都能回到同一页面。 */
export function useRoute(): { route: RouteId; navigate: (route: RouteId) => void } {
  const [route, setRoute] = useState<RouteId>(() => pathToRoute(window.location.pathname));

  useEffect(() => {
    const handlePopState = () => setRoute(pathToRoute(window.location.pathname));
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const navigate = useCallback((next: RouteId) => {
    const path = routeToPath(next);
    if (window.location.pathname !== path) window.history.pushState(null, "", path);
    setRoute(next);
  }, []);

  return { route, navigate };
}
