import type { SceneEntry } from "../api/types.js";

export type ScheduleForm =
  | { mode: "daily"; hour: number; minute: number }
  | { mode: "workdays"; hour: number; minute: number }
  | { mode: "weekly"; hour: number; minute: number; weekdays: readonly number[] }
  | { mode: "monthly"; hour: number; minute: number; day: number }
  | { mode: "minutes"; interval: number }
  | { mode: "hours"; interval: number }
  | { mode: "keep"; expression: string };

export interface ScenePromptForm {
  id: string;
  title: string;
  body: string;
  icon: string;
  schedule: ScheduleForm;
  scheduleId: string;
  original: Record<string, unknown>;
}

export interface SceneBusinessForm {
  original: SceneEntry;
  prompts: ScenePromptForm[];
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function localized(value: unknown): string {
  const text = record(value);
  return typeof text.cn === "string" ? text.cn : typeof text.en === "string" ? text.en : "";
}

function integer(value: number, min: number, max: number): number {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error("请选择有效的时间或日期");
  return value;
}

export function buildSchedule(value: ScheduleForm): string {
  if (value.mode === "keep") {
    if (!value.expression.trim()) throw new Error("原有调度不能为空");
    return value.expression;
  }
  if (value.mode === "minutes" || value.mode === "hours") {
    const interval = integer(value.interval, 1, value.mode === "minutes" ? 59 : 23);
    return value.mode === "minutes" ? `*/${interval} * * * *` : `0 */${interval} * * *`;
  }
  const prefix = `${integer(value.minute, 0, 59)} ${integer(value.hour, 0, 23)}`;
  if (value.mode === "daily") return `${prefix} * * *`;
  if (value.mode === "workdays") return `${prefix} * * 1-5`;
  if (value.mode === "monthly") return `${prefix} ${integer(value.day, 1, 31)} * *`;
  const days = [...new Set(value.weekdays.map((day) => integer(day, 0, 6)))].sort((a, b) => a - b);
  if (!days.length) throw new Error("请至少选择一个星期");
  return `${prefix} * * ${days.join(",")}`;
}

export const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

const pad = (value: number) => String(value).padStart(2, "0");

/** 调度的中文说明，用于列表展示；保留的复杂调度不暴露表达式。 */
export function describeSchedule(value: ScheduleForm): string {
  if (value.mode === "keep") return "保留原有复杂调度";
  if (value.mode === "minutes") return `每隔 ${value.interval} 分钟`;
  if (value.mode === "hours") return `每隔 ${value.interval} 小时`;
  const clock = `${pad(value.hour)}:${pad(value.minute)}`;
  if (value.mode === "daily") return `每天 ${clock}`;
  if (value.mode === "workdays") return `工作日 ${clock}`;
  if (value.mode === "monthly") return `每月 ${value.day} 日 ${clock}`;
  const days = [...value.weekdays].sort((a, b) => a - b).map((day) => WEEKDAY_LABELS[day]);
  return `每${days.join("、")} ${clock}`;
}
export function readSchedule(expression: string): ScheduleForm {
  const fields = expression.trim().split(/\s+/);
  const [minute, hour, day, month, weekday] = fields;
  if (fields.length !== 5) return { mode: "keep", expression };
  if (hour === "*" && day === "*" && month === "*" && weekday === "*" && /^\*\/\d+$/.test(minute!))
    return { mode: "minutes", interval: Number(minute!.slice(2)) };
  if (minute === "0" && day === "*" && month === "*" && weekday === "*" && /^\*\/\d+$/.test(hour!))
    return { mode: "hours", interval: Number(hour!.slice(2)) };
  if (!/^\d+$/.test(minute!) || !/^\d+$/.test(hour!) || month !== "*")
    return { mode: "keep", expression };
  const time = { hour: Number(hour), minute: Number(minute) };
  if (day === "*" && weekday === "*") return { mode: "daily", ...time };
  if (day === "*" && weekday === "1-5") return { mode: "workdays", ...time };
  if (day === "*" && /^[0-6](,[0-6])*$/.test(weekday!))
    return { mode: "weekly", ...time, weekdays: weekday!.split(",").map(Number) };
  if (/^\d+$/.test(day!) && weekday === "*") return { mode: "monthly", ...time, day: Number(day) };
  return { mode: "keep", expression };
}

export function readSceneForm(scene: SceneEntry): SceneBusinessForm {
  if (scene.scene !== "draft-suggestion" && scene.scene !== "scheduled-task")
    throw new Error("此历史场景请通过导入导出维护");
  const original = structuredClone(scene);
  const option = record(original.options.prompts);
  const cronOption = record(original.options.cronExpr);
  const crons = new Map<string, Record<string, unknown>>();
  if (Array.isArray(cronOption.items))
    for (const raw of cronOption.items) {
      const item = record(raw);
      if (typeof item.id === "string") crons.set(item.id, item);
    }
  const prompts = Array.isArray(option.items)
    ? option.items.map((raw) => {
        const item = record(raw);
        const refs = record(item.defaults).cronExpr;
        const scheduleId =
          Array.isArray(refs) && typeof refs[0] === "string"
            ? refs[0]
            : `schedule-${String(item.id)}`;
        const expression = localized(crons.get(scheduleId)?.contents) || "0 9 * * *";
        return {
          id: String(item.id ?? ""),
          title: localized(item.labels),
          body: localized(item.contents),
          icon: typeof item.img === "string" ? item.img : "",
          scheduleId,
          schedule: readSchedule(expression),
          original: item,
        };
      })
    : [];
  return { original, prompts };
}

/** 业务草稿只覆盖已编辑的内容，保留稳定身份及不相关的历史选项。 */
export function buildSceneForm(form: SceneBusinessForm): SceneEntry {
  const scene = structuredClone(form.original);
  const scheduled = scene.scene === "scheduled-task";
  if (!form.prompts.length) throw new Error("请至少保留一条提示词，或在列表中删除此场景");
  const seen = new Set<string>();
  for (const prompt of form.prompts) {
    if (!prompt.id || seen.has(prompt.id)) throw new Error("提示词身份重复，请重新添加条目");
    seen.add(prompt.id);
    if (!prompt.title.trim() || !prompt.body.trim()) throw new Error("请填写提示词标题和内容");
  }
  const options = scene.options;
  const oldCron = record(options.cronExpr);
  const cronItems = Array.isArray(oldCron.items) ? oldCron.items.map(record) : [];
  const cronById = new Map(cronItems.map((item) => [String(item.id), item]));
  const acceptedExpressions = new Map(
    cronItems.map((item) => [String(item.id), localized(item.contents)]),
  );
  const schedules = new Map<string, Record<string, unknown>>(
    cronItems.map((item) => [String(item.id), structuredClone(item)]),
  );
  const assigned = new Set<string>();
  const items = form.prompts.map((prompt) => {
    const item = structuredClone(prompt.original);
    item.id = prompt.id;
    item.type = "prompt";
    item.labels = { ...record(item.labels), cn: prompt.title.trim(), en: prompt.title.trim() };
    item.contents = { ...record(item.contents), cn: prompt.body.trim(), en: prompt.body.trim() };
    if (prompt.icon) item.img = prompt.icon;
    else delete item.img;
    if (scheduled) {
      const expression = buildSchedule(prompt.schedule);
      let id = prompt.scheduleId;
      // 多条提示词共享旧调度时，修改单条不能同时改变其它条目；分叉身份由提示词 ID 确定，重试不再生成。
      const shared = form.prompts.filter((entry) => entry.scheduleId === id).length > 1;
      if (shared && acceptedExpressions.get(id) !== expression) id = `schedule-${prompt.id}`;
      const previous = schedules.get(id);
      if (assigned.has(id) && previous && localized(previous.contents) !== expression)
        throw new Error("调度身份冲突，请重新添加条目");
      const cron = structuredClone(cronById.get(id) ?? { id, type: "cronExpr" });
      cron.labels = { ...record(cron.labels), cn: expression, en: expression };
      cron.contents = { ...record(cron.contents), cn: expression, en: expression };
      schedules.set(id, cron);
      assigned.add(id);
      item.defaults = { ...record(item.defaults), cronExpr: [id] };
    }
    return item;
  });
  options.prompts = { ...record(options.prompts), items };
  if (scheduled)
    options.cronExpr = {
      ...oldCron,
      id: oldCron.id ?? "cronExpr",
      type: oldCron.type ?? "cronExpr",
      contents: oldCron.contents ?? { cn: "调度", en: "调度" },
      items: [...schedules.values()],
    };
  return scene;
}
