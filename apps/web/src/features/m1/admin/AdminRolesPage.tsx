import { Permission, type RoleDto } from "@campus/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp, Button, Checkbox, Form, Input, Modal, Popconfirm, Select } from "antd";
import { useState } from "react";
import { myPermissionsKey, useMyPermissions } from "../../../lib/useMyPermissions";
import { LoadError } from "../LoadError";
import { AdminFrame } from "./AdminFrame";
import { describeAdminError } from "./admin.model";
import { createRole, deleteRole, fetchRoles, roleKeys, updateRole } from "./admin-api";
import {
  canDeleteRole,
  canEditRole,
  conflictOptions,
  deletePrompt,
  grantOf,
  inheritOptions,
  MATRIX_GROUPS,
  PERMISSION_GROUP_OPTIONS,
  ROLE_CODE_PATTERN,
  type RoleFormValues,
  roleFormValues,
  roleLinks,
  roleNames,
  toCreateRole,
  toUpdateRole,
} from "./roles-admin.model";

/**
 * Roles and what they may do (REQ-M1-01, REQ-M1-03; TASK-040), for system administrators, as one
 * role x permission matrix with a row group per module (REQ-X-07). A change applies at once:
 * every service asks platform on each call. Built-in roles keep their names, the administrator
 * role holds everything, created roles may be renamed or deleted. A role may inherit others and
 * be in conflict with others (TASK-088); the matrix marks what a role holds by inheritance.
 */
export function AdminRolesPage() {
  const queryClient = useQueryClient();
  const { message } = AntApp.useApp();
  const allowed = useMyPermissions().has(Permission.ROLE_MANAGE);
  const [editing, setEditing] = useState<RoleDto | "new" | null>(null);
  const roles = useQuery({ queryKey: roleKeys.roles, queryFn: fetchRoles, enabled: allowed });

  const changed = () => {
    void queryClient.invalidateQueries({ queryKey: roleKeys.roles });
    void queryClient.invalidateQueries({ queryKey: roleKeys.audit });
    void queryClient.invalidateQueries({ queryKey: myPermissionsKey });
  };
  const names = roleNames(roles.data ?? []);
  const save = useMutation({
    mutationFn: (values: RoleFormValues) =>
      editing === "new" || editing === null
        ? createRole(toCreateRole(values))
        : updateRole(editing.code, toUpdateRole(values)),
    onSuccess: (role) => {
      changed();
      setEditing(null);
      message.success(`${role.name}已保存，马上生效`);
    },
    onError: (error) => message.error(describeAdminError(error)),
  });
  const remove = useMutation({
    mutationFn: (role: RoleDto) => deleteRole(role.code),
    onSuccess: ({ removedFrom }, role) => {
      changed();
      message.success(
        removedFrom > 0
          ? `已删除${role.name}，并从 ${removedFrom} 个人身上去掉`
          : `已删除${role.name}`,
      );
    },
    onError: (error) => message.error(describeAdminError(error, "没有删除成功，请稍后再试")),
  });

  return (
    <AdminFrame
      title="角色和权限"
      lede="每一列是一个角色，每一行是一项权限，按模块分组。角色可以继承别的角色的权限，也可以和别的角色互斥（同一个人不能同时有）。改完马上生效，不用重新登录。"
      need={Permission.ROLE_MANAGE}
      actions={
        <Button type="primary" onClick={() => setEditing("new")}>
          新建角色
        </Button>
      }
    >
      {roles.isPending && allowed ? <p className="state">正在加载角色…</p> : null}
      {roles.isError ? (
        <LoadError what="角色" error={roles.error} onRetry={() => roles.refetch()} />
      ) : null}
      {roles.data ? (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the matrix scrolls sideways; keyboard users need to reach it
        <section className="role-matrix" aria-label="角色和权限表" tabIndex={0}>
          <table>
            <caption>每个角色能做的事：✓ 角色自己有，↳ 从继承的角色得到，— 没有</caption>
            <thead>
              <tr>
                <th scope="col" className="role-matrix__corner">
                  权限
                </th>
                {roles.data.map((role) => (
                  <th
                    key={role.code}
                    scope="col"
                    className="role-matrix__role"
                    data-role-code={role.code}
                    title={role.description ?? undefined}
                  >
                    <span className="role-matrix__name">{role.name}</span>
                    <span className="role-matrix__meta">
                      {role.code} · {role.userCount} 人
                    </span>
                    {roleLinks(role, names).map((line) => (
                      <span key={line} className="role-matrix__link">
                        {line}
                      </span>
                    ))}
                    {role.builtIn ? <span className="admin-flag">内置</span> : null}
                  </th>
                ))}
              </tr>
            </thead>
            {MATRIX_GROUPS.map((group) => (
              <tbody key={group.module}>
                <tr className="role-matrix__group">
                  <th scope="rowgroup" colSpan={roles.data.length + 1}>
                    {group.title}
                  </th>
                </tr>
                {group.rows.map((row) => (
                  <tr key={row.permission}>
                    <th scope="row" className="role-matrix__perm">
                      {row.label}
                      {row.grantable ? null : (
                        <span className="role-matrix__fixed">不能授予别的角色</span>
                      )}
                    </th>
                    {roles.data.map((role) => {
                      const { on, from } = grantOf(role, row.permission, roles.data);
                      const via = from.length > 0 ? `继承自${from.join("、")}` : null;
                      return (
                        <td
                          key={role.code}
                          data-role-code={role.code}
                          data-permission={row.permission}
                          data-on={on}
                          data-inherited={via !== null}
                          title={via ?? undefined}
                        >
                          <span
                            role="img"
                            aria-label={`${role.name}${on ? (via ? `${via}，有` : "有") : "没有"}这项权限`}
                          >
                            {via ? "↳" : on ? "✓" : "—"}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              <tr>
                <th scope="row" className="role-matrix__perm">
                  操作
                </th>
                {roles.data.map((role) => (
                  <td key={role.code} className="role-matrix__actions">
                    {canEditRole(role) ? (
                      <Button
                        size="small"
                        aria-label={`修改${role.name}`}
                        onClick={() => setEditing(role)}
                      >
                        修改
                      </Button>
                    ) : (
                      <span className="item-panel__note">始终全部</span>
                    )}
                    {canDeleteRole(role) ? (
                      <Popconfirm
                        title={`删除${role.name}？`}
                        description={deletePrompt(role)}
                        okText="删除"
                        okButtonProps={{ danger: true }}
                        cancelText="不删"
                        onConfirm={() => remove.mutate(role)}
                      >
                        <Button size="small" danger aria-label={`删除${role.name}`}>
                          删除
                        </Button>
                      </Popconfirm>
                    ) : null}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </section>
      ) : null}

      <Modal
        open={editing !== null}
        title={editing === "new" ? "新建角色" : "修改角色"}
        footer={null}
        onCancel={() => setEditing(null)}
        destroyOnHidden
        width={640}
      >
        <RoleForm
          role={editing === "new" ? null : editing}
          roles={roles.data ?? []}
          pending={save.isPending}
          onSubmit={(values) => save.mutate(values)}
          onCancel={() => setEditing(null)}
        />
      </Modal>
    </AdminFrame>
  );
}

interface RoleFormProps {
  role: RoleDto | null;
  /** Every role, for choosing what this one inherits and is in conflict with. */
  roles: readonly RoleDto[];
  pending: boolean;
  onSubmit: (values: RoleFormValues) => void;
  onCancel: () => void;
}

function RoleForm({ role, roles, pending, onSubmit, onCancel }: RoleFormProps) {
  const builtIn = role?.builtIn ?? false;
  return (
    <Form<RoleFormValues>
      layout="vertical"
      requiredMark={false}
      initialValues={roleFormValues(role)}
      onFinish={onSubmit}
      data-testid="role-form"
    >
      <Form.Item
        name="code"
        label="代码"
        extra="小写字母、数字和下划线，例如 librarian；建好后不能改。"
        rules={[
          { required: true, message: "请填代码" },
          { pattern: ROLE_CODE_PATTERN, message: "只用小写字母、数字和下划线，2 到 32 个字符" },
        ]}
      >
        <Input disabled={role !== null} autoComplete="off" />
      </Form.Item>
      <Form.Item
        name="name"
        label="名称"
        extra={builtIn ? "内置角色不能改名。" : undefined}
        rules={[
          { required: true, whitespace: true, message: "请填名称" },
          { max: 20, message: "名称最多 20 个字" },
        ]}
      >
        <Input disabled={builtIn} />
      </Form.Item>
      <Form.Item
        name="description"
        label="说明"
        rules={[{ max: 100, message: "说明最多 100 个字" }]}
      >
        <Input.TextArea disabled={builtIn} autoSize={{ minRows: 1, maxRows: 3 }} />
      </Form.Item>
      <Form.Item name="permissions" label="能做的事">
        <Checkbox.Group className="role-form__perms">
          {PERMISSION_GROUP_OPTIONS.map((group) => (
            <fieldset key={group.title} className="role-form__group">
              <legend>{group.title}</legend>
              {group.options.map((option) => (
                <Checkbox key={option.value} value={option.value}>
                  {option.label}
                </Checkbox>
              ))}
            </fieldset>
          ))}
        </Checkbox.Group>
      </Form.Item>
      <Form.Item
        name="inherits"
        label="继承自"
        extra="选中角色能做的事，这个角色也都能做，以后它们的权限变了也跟着变。不能继承系统管理员。"
      >
        <Select
          mode="multiple"
          allowClear
          placeholder="不继承"
          options={inheritOptions(role, roles)}
          optionFilterProp="label"
        />
      </Form.Item>
      <Form.Item
        name="conflictsWith"
        label="互斥角色"
        extra="同一个人不能同时有这个角色和互斥角色，例如申请人和审批人。"
      >
        <Select
          mode="multiple"
          allowClear
          placeholder="没有互斥"
          options={conflictOptions(role, roles)}
          optionFilterProp="label"
        />
      </Form.Item>
      <div className="room-form__actions">
        <Button onClick={onCancel}>取消</Button>
        <Button type="primary" htmlType="submit" loading={pending}>
          保存
        </Button>
      </div>
    </Form>
  );
}
