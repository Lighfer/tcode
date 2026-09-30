import { toast } from "@/components/ui/toast.js";
import type { IntlInstance } from "@/i18n/IntlProvider.js";

// 反馈统一走内部「同讯反馈」渠道：应用内不外链、不预填日志或路径，入口只提示渠道名称。
export function showTCodeFeedbackTip(intl: IntlInstance): void {
  toast(intl.formatMessage({ id: "feedback.channelTip" }));
}
