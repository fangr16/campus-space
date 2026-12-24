import { type SettingDto, SettingKey } from "@campus/contracts";

/** One editable booking rule (REQ-M1-04); the server checks the same bounds. */
export interface RuleField {
  key: SettingKey;
  label: string;
  hint: string;
  suffix: string;
  min: number;
  max: number;
  /** Fixed choices instead of a number box. */
  choices?: readonly number[];
}

export const RULE_FIELDS: readonly RuleField[] = [
  {
    key: SettingKey.RESERVATION_MAX_HOURS,
    label: "每次最长",
    hint: "学生一次最多能约多久。",
    suffix: "小时",
    min: 1,
    max: 12,
  },
  {
    key: SettingKey.RESERVATION_SLOT_MINUTES,
    label: "时段长度",
    hint: "预约的开始和结束都对齐到这个长度，默认整点。",
    suffix: "分钟",
    min: 30,
    max: 60,
    choices: [30, 60],
  },
  {
    key: SettingKey.RESERVATION_BOOK_AHEAD_DAYS,
    label: "可以提前",
    hint: "包括今天：3 天就是今天、明天和后天。",
    suffix: "天",
    min: 1,
    max: 14,
  },
  {
    key: SettingKey.RESERVATION_MAX_UPCOMING,
    label: "同时最多",
    hint: "一个学生还没开始的预约最多几个。",
    suffix: "个",
    min: 1,
    max: 10,
  },
];

export type RuleValues = Partial<Record<SettingKey, number>>;

/** The stored values of the editable rules, as numbers for the form. */
export function ruleValues(settings: readonly SettingDto[]): RuleValues {
  return Object.fromEntries(
    RULE_FIELDS.map((field) => [
      field.key,
      Number(settings.find((s) => s.key === field.key)?.value ?? field.min),
    ]),
  );
}

/** Only the rules whose value changed, in form order, ready for PUT /settings/:key. */
export function changedRules(
  settings: readonly SettingDto[],
  values: RuleValues,
): { key: SettingKey; value: string }[] {
  const stored = ruleValues(settings);
  return RULE_FIELDS.flatMap((field) => {
    const value = values[field.key];
    return value === undefined || value === stored[field.key]
      ? []
      : [{ key: field.key, value: String(value) }];
  });
}
