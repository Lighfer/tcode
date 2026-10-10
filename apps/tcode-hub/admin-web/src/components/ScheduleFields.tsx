import { Field } from "./ui.js";
import type { ScheduleForm } from "../lib/sceneBusinessForm.js";

const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const modes = [
  ["daily", "每天"],
  ["workdays", "工作日"],
  ["weekly", "每周"],
  ["monthly", "每月"],
  ["minutes", "每隔几分钟"],
  ["hours", "每隔几小时"],
] as const;
function defaultSchedule(mode: ScheduleForm["mode"]): ScheduleForm {
  if (mode === "minutes" || mode === "hours")
    return { mode, interval: mode === "minutes" ? 15 : 2 };
  if (mode === "weekly") return { mode, hour: 9, minute: 0, weekdays: [1] };
  if (mode === "monthly") return { mode, hour: 9, minute: 0, day: 1 };
  return { mode: mode === "workdays" ? "workdays" : "daily", hour: 9, minute: 0 };
}

export function ScheduleFields({
  value,
  onChange,
  disabled = false,
}: {
  value: ScheduleForm;
  onChange: (value: ScheduleForm) => void;
  disabled?: boolean;
}) {
  const clock = "hour" in value;
  return (
    <section className="form-section">
      <div className="form-section__heading">
        <h3>执行时间</h3>
        <p>客户端创建任务时使用此调度，保存模板不会启动任务。</p>
      </div>
      <div className="form-grid">
        <Field label="执行频率">
          {(id) => (
            <select
              id={id}
              className="input"
              value={value.mode}
              disabled={disabled}
              onChange={(event) =>
                onChange(defaultSchedule(event.target.value as ScheduleForm["mode"]))
              }
            >
              {value.mode === "keep" ? <option value="keep">保留原有复杂调度</option> : null}
              {modes.map(([mode, label]) => (
                <option key={mode} value={mode}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </Field>
        {value.mode === "minutes" || value.mode === "hours" ? (
          <Field label={value.mode === "minutes" ? "间隔分钟" : "间隔小时"}>
            {(id) => (
              <select
                id={id}
                className="input"
                value={value.interval}
                disabled={disabled}
                onChange={(event) => onChange({ ...value, interval: Number(event.target.value) })}
              >
                {[
                  ...new Set([
                    value.interval,
                    ...(value.mode === "minutes" ? [5, 10, 15, 20, 30] : [1, 2, 3, 4, 6, 8, 12]),
                  ]),
                ]
                  .sort((a, b) => a - b)
                  .map((number) => (
                    <option value={number} key={number}>
                      {number} {value.mode === "minutes" ? "分钟" : "小时"}
                    </option>
                  ))}
              </select>
            )}
          </Field>
        ) : null}
        {clock ? (
          <Field label="小时">
            {(id) => (
              <select
                id={id}
                className="input"
                value={value.hour}
                disabled={disabled}
                onChange={(event) => onChange({ ...value, hour: Number(event.target.value) })}
              >
                {Array.from({ length: 24 }, (_, hour) => (
                  <option key={hour} value={hour}>
                    {String(hour).padStart(2, "0")} 时
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}
        {clock ? (
          <Field label="分钟">
            {(id) => (
              <select
                id={id}
                className="input"
                value={value.minute}
                disabled={disabled}
                onChange={(event) => onChange({ ...value, minute: Number(event.target.value) })}
              >
                {Array.from({ length: 60 }, (_, minute) => (
                  <option key={minute} value={minute}>
                    {String(minute).padStart(2, "0")} 分
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}
        {value.mode === "monthly" ? (
          <Field label="每月日期" hint="所选日期在某个月不存在时，该月不会执行。">
            {(id) => (
              <select
                id={id}
                className="input"
                value={value.day}
                disabled={disabled}
                onChange={(event) => onChange({ ...value, day: Number(event.target.value) })}
              >
                {Array.from({ length: 31 }, (_, index) => (
                  <option key={index} value={index + 1}>
                    {index + 1} 日
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}
      </div>
      {value.mode === "weekly" ? (
        <fieldset className="choice-group">
          <legend>选择星期</legend>
          <div className="choice-row">
            {weekdays.map((label, day) => (
              <label className="choice-chip" key={day}>
                <input
                  type="checkbox"
                  checked={value.weekdays.includes(day)}
                  disabled={disabled}
                  onChange={(event) =>
                    onChange({
                      ...value,
                      weekdays: event.target.checked
                        ? [...value.weekdays, day]
                        : value.weekdays.filter((item) => item !== day),
                    })
                  }
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {value.mode === "keep" ? (
        <p className="field__hint">可以直接保留现有复杂调度，或选择上面的常用频率重新设置。</p>
      ) : null}
    </section>
  );
}
