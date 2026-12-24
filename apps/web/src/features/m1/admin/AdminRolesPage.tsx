import {
  GRANTABLE_PERMISSIONS,
  PERMISSION_LABELS,
  Permission,
  type RoleDto,
} from "@campus/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp, Button, Checkbox, Form, Input, Modal, Popconfirm } from "antd";
import { useState } from "react";
import { LoadError } from "../LoadError";
import { AdminFrame } from "./AdminFrame";
import { describeAdminError } from "./admin.model";
import { createRole, deleteRole, fetchRoles, roleKeys, updateRole } from "./admin-api";
import {
  canDeleteRole,
  canEditRole,
  deletePrompt,
  PERMISSION_OPTIONS,
  ROLE_CODE_PATTERN,
  type RoleFormValues,
  roleFormValues,
  toCreateRole,
  toUpdateRole,
} from "./roles-admin.model";
import { myPermissionsKey, useMyPermissions } from "./useMyPermissions";

/**
 * Roles and what they may do (REQ-M1-01, REQ-M1-03; TASK-040), for system administrators. A
 * change applies at once: M1 asks platform on every management call. Built-in roles keep their
 * names, the administrator role holds everything, created roles may be renamed or deleted.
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
      lede="新建角色，勾选它能做的事，再到用户页把角色给人。改完马上生效，不用重新登录。"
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
        <ul className="role-list">
          {roles.data.map((role) => (
            <li key={role.code} className="role-card m1-card" data-role-code={role.code}>
              <div className="role-card__head">
                <h2 className="role-card__name">{role.name}</h2>
                <span className="role-card__code">{role.code}</span>
                {role.builtIn ? <span className="admin-flag">内置</span> : null}
                <span className="role-card__count">{role.userCount} 人</span>
              </div>
              {role.description ? <p className="role-card__about">{role.description}</p> : null}
              <ul className="role-card__perms" aria-label={`${role.name}能做的事`}>
                {GRANTABLE_PERMISSIONS.map((p) => (
                  <li key={p} data-on={role.permissions.includes(p)}>
                    {role.permissions.includes(p) ? "✓ " : "— "}
                    {PERMISSION_LABELS[p]}
                  </li>
                ))}
              </ul>
              <div className="role-card__actions">
                {canEditRole(role) ? (
                  <Button onClick={() => setEditing(role)}>修改</Button>
                ) : (
                  <span className="item-panel__note">系统管理员始终拥有全部权限</span>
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
                    <Button danger>删除</Button>
                  </Popconfirm>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <Modal
        open={editing !== null}
        title={editing === "new" ? "新建角色" : "修改角色"}
        footer={null}
        onCancel={() => setEditing(null)}
        destroyOnHidden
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
        <Checkbox.Group options={PERMISSION_OPTIONS} className="role-form__perms" />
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
