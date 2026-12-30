import { Permission, type RoleDto } from "@campus/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp, Button, Checkbox, Form, Input, Modal, Popconfirm } from "antd";
import { useState } from "react";
import { myPermissionsKey, useMyPermissions } from "../../../lib/useMyPermissions";
import { LoadError } from "../LoadError";
import { AdminFrame } from "./AdminFrame";
import { describeAdminError } from "./admin.model";
import { createRole, deleteRole, fetchRoles, roleKeys, updateRole } from "./admin-api";
import {
  canDeleteRole,
  canEditRole,
  deletePrompt,
  holds,
  MATRIX_GROUPS,
  PERMISSION_GROUP_OPTIONS,
  ROLE_CODE_PATTERN,
  type RoleFormValues,
  roleFormValues,
  toCreateRole,
  toUpdateRole,
} from "./roles-admin.model";

/**
 * Roles and what they may do (REQ-M1-01, REQ-M1-03; TASK-040), for system administrators, as one
 * role x permission matrix with a row group per module (REQ-X-07). A change applies at once:
 * every service asks platform on each call. Built-in roles keep their names, the administrator
 * role holds everything, created roles may be renamed or deleted.
 */
export function AdminRolesPage() {
  const queryClient = useQueryClient();
  const { message } = AntApp.useApp();
  const allowed = useMyPermissions().has(Permission.ROLE_MANAGE);
  const [editing, setEditing] = useState<RoleDto | "new" | null>(null);
  const roles = useQuery({ queryKey: roleKeys.roles, queryFn: fetchRoles, enabled: allowed });

  const changed = () => {
    void queryClient.invalidateQueries({ queryKey: roleKeys.roles });
    void queryClient.invalidateQueries({ queryKey: myPermissionsKey });
  };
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
      lede="每一列是一个角色，每一行是一项权限，按模块分组。新建角色、勾选权限，再到用户页把角色给人。改完马上生效，不用重新登录。"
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
            <caption>每个角色能做的事：✓ 有这项权限，— 没有</caption>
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
                      const on = holds(role, row.permission);
                      return (
                        <td
                          key={role.code}
                          data-role-code={role.code}
                          data-permission={row.permission}
                          data-on={on}
                        >
                          <span role="img" aria-label={`${role.name}${on ? "有" : "没有"}这项权限`}>
                            {on ? "✓" : "—"}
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
  pending: boolean;
  onSubmit: (values: RoleFormValues) => void;
  onCancel: () => void;
}

function RoleForm({ role, pending, onSubmit, onCancel }: RoleFormProps) {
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
      <div className="room-form__actions">
        <Button onClick={onCancel}>取消</Button>
        <Button type="primary" htmlType="submit" loading={pending}>
          保存
        </Button>
      </div>
    </Form>
  );
}
