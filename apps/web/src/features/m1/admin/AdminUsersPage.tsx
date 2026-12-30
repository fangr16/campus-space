import { MAX_USERS_FOUND, Permission, type UserSummary } from "@campus/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp, Button, Checkbox, Input, Modal } from "antd";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { myPermissionsKey, useMyPermissions } from "../../../lib/useMyPermissions";
import { LoadError } from "../LoadError";
import { AdminFrame } from "./AdminFrame";
import { describeAdminError } from "./admin.model";
import { fetchRoles, roleKeys, searchUsers, setUserRoles } from "./admin-api";
import { roleLabel, roleNames } from "./roles-admin.model";

/**
 * Finding people and giving them roles (REQ-M1-01; TASK-040), for system administrators. A role
 * given here applies at once; the last active administrator cannot lose that role, and nobody
 * may hold two roles in conflict (TASK-088).
 */
export function AdminUsersPage() {
  const queryClient = useQueryClient();
  const { message } = AntApp.useApp();
  const allowed = useMyPermissions().has(Permission.ROLE_MANAGE);
  const [params, setParams] = useSearchParams();
  const q = params.get("q")?.trim() ?? "";
  const [editing, setEditing] = useState<UserSummary | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);

  const roles = useQuery({ queryKey: roleKeys.roles, queryFn: fetchRoles, enabled: allowed });
  const users = useQuery({
    queryKey: roleKeys.users(q),
    queryFn: () => searchUsers(q),
    enabled: allowed && q.length > 0,
    placeholderData: keepPreviousData,
  });
  const names = roleNames(roles.data ?? []);
  const save = useMutation({
    mutationFn: () => setUserRoles(editing?.id ?? "", chosen),
    onSuccess: (user) => {
      void queryClient.invalidateQueries({ queryKey: ["platform", "users"] });
      void queryClient.invalidateQueries({ queryKey: roleKeys.roles });
      void queryClient.invalidateQueries({ queryKey: roleKeys.audit });
      void queryClient.invalidateQueries({ queryKey: myPermissionsKey });
      setEditing(null);
      message.success(`${user.displayName}的角色已保存，马上生效`);
    },
    onError: (error) => message.error(describeAdminError(error)),
  });
  const edit = (user: UserSummary) => {
    setChosen(user.roles);
    setEditing(user);
  };

  return (
    <AdminFrame
      title="用户"
      lede="按学号或姓名找人，给他加上或去掉角色。改完马上生效，不用重新登录。"
      need={Permission.ROLE_MANAGE}
      actions={
        <Input.Search
          allowClear
          defaultValue={q}
          placeholder="学号或姓名"
          aria-label="查找用户"
          className="admin-search"
          onSearch={(value) =>
            setParams(value.trim() ? { q: value.trim() } : {}, { replace: true })
          }
        />
      }
    >
      {q.length === 0 ? <p className="state">输入学号或姓名查找用户。</p> : null}
      {users.isError ? (
        <LoadError what="用户" error={users.error} onRetry={() => users.refetch()} />
      ) : null}
      {q.length > 0 && users.data?.length === 0 ? <p className="state">没有找到"{q}"。</p> : null}
      {q.length > 0 && users.data && users.data.length > 0 ? (
        <>
          {users.data.length >= MAX_USERS_FOUND ? (
            <p className="item-panel__warn" role="status">
              只列出了前 {MAX_USERS_FOUND} 个，换个更具体的关键词。
            </p>
          ) : null}
          <ul className="user-list">
            {users.data.map((user) => (
              <li key={user.id} className="user-row m1-card" data-username={user.username}>
                <span className="user-row__who">
                  <b>{user.displayName}</b>
                  <span className="user-row__meta">
                    {user.username}
                    {user.departmentId ? ` · ${user.departmentId}` : ""}
                  </span>
                </span>
                <span className="user-row__roles">
                  {user.isActive ? null : <span className="admin-flag">已停用</span>}
                  {user.roles.length === 0 ? (
                    <span className="user-row__meta">没有角色</span>
                  ) : (
                    user.roles.map((code) => (
                      <span key={code} className="admin-flag" data-tone="role">
                        {names.get(code) ?? code}
                      </span>
                    ))
                  )}
                </span>
                <Button onClick={() => edit(user)}>改角色</Button>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <Modal
        open={editing !== null}
        title={editing ? `${editing.displayName}的角色` : "角色"}
        okText="保存"
        cancelText="取消"
        okButtonProps={{ loading: save.isPending }}
        onOk={() => save.mutate()}
        onCancel={() => setEditing(null)}
        destroyOnHidden
      >
        <p className="item-panel__note">没有任何角色的人也能登录，当普通用户用。</p>
        <Checkbox.Group
          value={chosen}
          onChange={(values) => setChosen(values.map(String))}
          className="role-form__perms"
          options={(roles.data ?? []).map((role) => ({
            value: role.code,
            label: roleLabel(role.code, names),
          }))}
        />
      </Modal>
    </AdminFrame>
  );
}
