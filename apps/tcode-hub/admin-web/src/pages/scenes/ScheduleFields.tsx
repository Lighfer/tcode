import { Checkbox, Form, Select } from "antd";
import { Field } from "../../components/Field.js";
import { WEEKDAY_LABELS, type ScheduleForm } from "../../lib/sceneBusinessForm.js";

const MODES = [
  { value: "daily", label: "每天" },
  { value: "workdays", label: "工作日" },
  { value: "weekly", label: "每周" },
  { value: "monthly", label: "每月" },
  { value: "minutes", label: "每隔几分钟" },
  { value: "hours", label: "每隔几小时" },
];
const MINUTE_INTERVALS = [5, 10, 15, 20, 30];
// Hub 只接受不小于 2 的小时间隔，1 小时会被拒绝，因此不提供。
const HOUR_INTERVALS = [2, 3, 4, 6, 8, 12];

function defaultSchedule(mode: ScheduleForm["mode"]): ScheduleForm {
  if (mode === "minutes" || mode === "hours")
    return { mode, interval: mode === "minutes" ? 15 : 2 };
  if (mode === "weekly") return { mode, hour: 9, minute: 0, weekdays: [1] };
  if (mode === "monthly") return { mode, hour: 9, minute: 0, day: 1 };
  return { mode: mode === "workdays" ? "workdays" : "daily", hour: 9, minute: 0 };
}

const range = (count: number, label: (value: number) => string, start = 0) =>
  Array.from({ length: count }, (_, index) => ({
    value: start + index,
    label: label(start + index),
  }));
const pad = (value: number) => String(value).padStart(2, "0");

interface ScheduleFieldsProps {
  value: ScheduleForm;
  onChange: (value: ScheduleForm) => void;
}

/** 执行时间：选择常用频率与时间，不要求填写 cron；无法还原为常用频率的历史调度可以保留。 */
export function ScheduleFields({ value, onChange }: ScheduleFieldsProps) {
  const interval = value.mode === "minutes" || value.mode === "hours" ? value : null;
  const intervalChoices = interval
    ? [
        ...new Set([
          interval.interval,
          ...(interval.mode === "minutes" ? MINUTE_INTERVALS : HOUR_INTERVALS),
        ]),
      ].sort((a, b) => a - b)
    : [];
  return (
    <>
      <div className="form-grid">
        <Field label="执行频率" extra="客户端创建任务时使用此调度，保存模板不会启动任务。">
          {(id) => (
            <Select
              id={id}
              value={value.mode}
              options={[
                ...(value.mode === "keep" ? [{ value: "keep", label: "保留原有复杂调度" }] : []),
                ...MODES,
              ]}
              onChange={(mode: ScheduleForm["mode"]) => {
                if (mode !== "keep") onChange(defaultSchedule(mode));
              }}
            />
          )}
        </Field>
        {interval ? (
          <Field label={interval.mode === "minutes" ? "间隔分钟" : "间隔小时"}>
            {(id) => (
              <Select
                id={id}
                value={interval.interval}
                options={intervalChoices.map((choice) => ({
                  value: choice,
                  label: `${choice} ${interval.mode === "minutes" ? "分钟" : "小时"}`,
                }))}
                onChange={(next) => onChange({ ...interval, interval: next })}
              />
            )}
          </Field>
        ) : null}
        {"hour" in value ? (
          <>
            <Field label="小时">
              {(id) => (
                <Select
                  id={id}
                  value={value.hour}
                  options={range(24, (hour) => `${pad(hour)} 时`)}
                  onChange={(hour) => onChange({ ...value, hour })}
                />
              )}
            </Field>
            <Field label="分钟">
              {(id) => (
                <Select
                  id={id}
                  value={value.minute}
                  options={range(60, (minute) => `${pad(minute)} 分`)}
                  onChange={(minute) => onChange({ ...value, minute })}
                />
              )}
            </Field>
          </>
        ) : null}
        {value.mode === "monthly" ? (
          <Field label="每月日期" extra="所选日期在某个月不存在时，该月不会执行。">
            {(id) => (
              <Select
                id={id}
                value={value.day}
                options={range(31, (day) => `${day} 日`, 1)}
                onChange={(day) => onChange({ ...value, day })}
              />
            )}
          </Field>
        ) : null}
      </div>
      {value.mode === "weekly" ? (
        <Form.Item label="选择星期">
          <Checkbox.Group
            aria-label="选择星期"
            value={[...value.weekdays]}
            options={WEEKDAY_LABELS.map((label, day) => ({ value: day, label }))}
            onChange={(weekdays) => onChange({ ...value, weekdays: weekdays as number[] })}
          />
        </Form.Item>
      ) : null}
    </>
  );
}
