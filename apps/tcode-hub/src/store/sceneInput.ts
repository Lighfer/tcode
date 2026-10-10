import { z } from "zod";

export class SceneValidationError extends Error {}

const localized = z.record(z.string().max(32), z.string().max(32_000));
const itemSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    type: z.string().max(128).optional(),
    contents: localized,
    labels: localized,
    defaults: z
      .record(z.string().max(128), z.array(z.string().min(1).max(128)).max(1000))
      .optional(),
    on_finish: z.string().max(256).nullable().optional(),
  })
  .passthrough();
const optionSchema = z.object({ items: z.array(itemSchema).max(1000).optional() }).passthrough();

/** 与客户端可视化调度的常用五段子集一致，拒绝会在打开表单时被改写的表达式。 */
function isVisualCron(input: string): boolean {
  const expression = input.trim().replace(/\s+/gu, " ");
  const parts = expression.split(" ");
  if (parts.length !== 5) return false;
  const [minute, hour, day, month, weekday] = parts as [string, string, string, string, string];
  const number = (value: string, min: number, max: number) =>
    /^\d+$/u.test(value) &&
    Number(value) >= min &&
    Number(value) <= max &&
    String(Number(value)) === value;
  const interval = (value: string, min: number, max: number) =>
    /^\*\/[1-9]\d*$/u.test(value) && number(value.slice(2), min, max);
  if (interval(minute, 1, 59))
    return hour === "*" && day === "*" && month === "*" && weekday === "*";
  if (!number(minute, 0, 59) || month !== "*") return false;
  if (hour === "*" || interval(hour, 2, 23)) return day === "*" && weekday === "*";
  if (!number(hour, 0, 23)) return false;
  if (number(day, 1, 31) || interval(day, 2, 31)) return weekday === "*";
  if (day !== "*") return false;
  if (weekday === "*" || weekday === "1-5") return true;
  const days = weekday.split(",");
  return (
    days.every((value) => number(value, 0, 6)) &&
    [...new Set(days.map(Number))].sort().join(",") === weekday
  );
}

export function validateConsumedScenes(
  scenes: readonly { namespace: string; scene: string; options: Record<string, unknown> }[],
): void {
  const seen = new Set<string>();
  for (const scene of scenes) {
    if (scene.scene !== "draft-suggestion" && scene.scene !== "scheduled-task") continue;
    if (seen.has(scene.scene))
      throw new SceneValidationError(`场景 ${scene.scene} 只能登记一次，客户端不按命名空间区分`);
    seen.add(scene.scene);
    const parsed = z.record(z.string().max(128), optionSchema).safeParse(scene.options);
    if (!parsed.success)
      throw new SceneValidationError(
        `场景 ${scene.scene} 的条目必须包含唯一 id、labels 和 contents`,
      );
    const options = parsed.data;
    for (const option of Object.values(options)) {
      const ids = new Set<string>();
      for (const item of option.items ?? []) {
        if (ids.has(item.id))
          throw new SceneValidationError(`场景 ${scene.scene} 的选项条目 ID 重复: ${item.id}`);
        ids.add(item.id);
        if (item.on_finish?.split(",").some((action) => action.trim() !== "NAVIGATE:AUTOMATIONS"))
          throw new SceneValidationError("场景完成动作只支持打开定时任务页");
        for (const [key, defaults] of Object.entries(item.defaults ?? {})) {
          if (defaults.some((id) => !options[key]?.items?.some((candidate) => candidate.id === id)))
            throw new SceneValidationError(`场景默认引用不存在: ${key}`);
        }
      }
    }
    if (scene.scene !== "scheduled-task") continue;
    for (const prompt of options.prompts?.items ?? []) {
      const cronIds = prompt.defaults?.cronExpr;
      if (!prompt.labels.cn?.trim() && !prompt.labels.en?.trim())
        throw new SceneValidationError("定时模板需要中文或英文标题");
      if (!cronIds?.length) throw new SceneValidationError("每个定时模板必须引用有效的调度条目");
      for (const id of cronIds) {
        const cron = options.cronExpr?.items?.find((item) => item.id === id);
        const values = [cron?.contents.en, cron?.contents.cn]
          .filter((value): value is string => Boolean(value?.trim()))
          .map((value) => value.trim());
        if (!values.length || !values.every((value) => value === values[0] && isVisualCron(value)))
          throw new SceneValidationError("调度必须为可视化的五段 cron，中文和英文表达式必须相同");
      }
    }
  }
}
