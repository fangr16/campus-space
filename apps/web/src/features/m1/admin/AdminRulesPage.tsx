import { Permission, SettingKey } from "@campus/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp, Button, Form, InputNumber, Segmented } from "antd";
import { useMyPermissions } from "../../../lib/useMyPermissions";
import { fetchSettings } from "../api";
import { LoadError } from "../LoadError";
import { AdminFrame } from "./AdminFrame";
import { describeAdminError } from "./admin.model";
import { updateSetting } from "./admin-api";
import { changedRules, RULE_FIELDS, type RuleValues, ruleValues } from "./rules.model";

/**
 * Booking rules for system administrators (REQ-M1-04, 组长 2026-12-23). New values apply to new
 * bookings at once; bookings already made stay as they are. The time zone is shown but not
 * offered: changing it would shift every room's hours.
 */
export function AdminRulesPage() {
  const queryClient = useQueryClient();
  const { message } = AntApp.useApp();
  const allowed = useMyPermissions().has(Permission.M1_RULES_MANAGE);
  const settings = useQuery({
    queryKey: ["m1", "settings"],
    queryFn: fetchSettings,
    enabled: allowed,
  });
  const [form] = Form.useForm<RuleValues>();
  const save = useMutation({
    mutationFn: async (values: RuleValues) => {
      const changes = changedRules(settings.data ?? [], values);
      // One at a time: each is checked on its own, and a refusal names the first that failed.
      for (const change of changes) await updateSetting(change.key, change.value);
      return changes.length;
    },
    onSuccess: (count) => {
      message.success(count > 0 ? "已保存，新的预约马上按新规则来" : "没有改动");
    },
    onError: (error) => message.error(describeAdminError(error, "没有保存成功，请稍后再试")),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["m1", "settings"] }),
  });
  const timezone = settings.data?.find((s) => s.key === SettingKey.ROOM_TIMEZONE)?.value;

  return (
    <AdminFrame
      title="预约规则"
      lede="全校的自习室都按这些规则约座。改了以后，已经约好的预约不受影响。"
      need={Permission.M1_RULES_MANAGE}
    >
      {settings.isPending && allowed ? <p className="state">正在加载规则…</p> : null}
      {settings.isError ? (
        <LoadError what="预约规则" error={settings.error} onRetry={() => settings.refetch()} />
      ) : null}
      {settings.data ? (
        <section className="m1-card admin-card">
          <Form<RuleValues>
            form={form}
            layout="vertical"
            requiredMark={false}
            initialValues={ruleValues(settings.data)}
            onFinish={(values) => save.mutate(values)}
            className="rules-form"
            data-testid="rules-form"
          >
            {RULE_FIELDS.map((field) => (
              <Form.Item
                key={field.key}
                name={field.key}
                label={field.label}
                extra={field.hint}
                rules={[{ required: true, message: `请填${field.label}` }]}
              >
                {field.choices ? (
                  <Segmented<number>
                    options={field.choices.map((value) => ({
                      value,
                      label: `${value} ${field.suffix}`,
                    }))}
                    aria-label={field.label}
                  />
                ) : (
                  <InputNumber
                    min={field.min}
                    max={field.max}
                    precision={0}
                    suffix={field.suffix}
                    aria-label={field.label}
                  />
                )}
              </Form.Item>
            ))}
            <p className="rules-form__zone">
              时区：{timezone ?? "Asia/Shanghai"}（全校统一，不在这里改）
            </p>
            <Button type="primary" htmlType="submit" loading={save.isPending}>
              保存规则
            </Button>
          </Form>
        </section>
      ) : null}
    </AdminFrame>
  );
}
