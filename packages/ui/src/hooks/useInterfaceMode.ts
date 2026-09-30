import { useTCodeStoreWithDefault } from "@/store/StoreProvider.js";

export function useIsOfficeMode(): boolean {
  return useTCodeStoreWithDefault((state) => state.interfaceMode === "office", false);
}
