import { RefreshCw } from "lucide-react";
import { useI18n } from "../i18n/index.js";

export function RefreshButton({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="btn" disabled={loading} onClick={onClick}>
      <RefreshCw size={14} className={loading ? "spinner" : undefined} />
      {t("common.refresh")}
    </button>
  );
}
