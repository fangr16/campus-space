import { Permission, type PermissionAuditEntry } from "@campus/contracts";
import { useQuery } from "@tanstack/react-query";
import { Table } from "antd";
import { useMyPermissions } from "../../../lib/useMyPermissions";
import { LoadError } from "../LoadError";
import { AdminFrame } from "./AdminFrame";
import { formatMoment } from "./admin.model";
import { fetchPermissionAudit, roleKeys } from "./admin-api";
import { auditAction } from "./roles-admin.model";

/** Times in the log are read on campus. */
const CAMPUS_TIME_ZONE = "Asia/Shanghai";

/**
 * Who changed which role, permission or assignment, and when (REQ-X-07, TASK-088), for holders
 * of `platform.audit.read`. The log is only ever added to; it shows the latest 200 changes.
 */
export function AdminAuditPage() {
  const allowed = useMyPermissions().has(Permission.AUDIT_READ);
  const log = useQuery({
    queryKey: roleKeys.audit,
    queryFn: fetchPermissionAudit,
    enabled: allowed,
  });

  return (
    <AdminFrame
      title="权限变更记录"
      lede="谁在什么时候新建、修改、删除了角色，或者给谁换了角色。记录只增不改，这里列出最近 200 条。"
      need={Permission.AUDIT_READ}
    >
      {log.isError ? (
        <LoadError what="权限变更记录" error={log.error} onRetry={() => log.refetch()} />
      ) : (
        <Table<PermissionAuditEntry>
          rowKey="id"
          size="middle"
          loading={log.isPending && allowed}
          dataSource={log.data ?? []}
          pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{ emptyText: "还没有变更" }}
          scroll={{ x: 720 }}
          columns={[
            {
              title: "时间",
              dataIndex: "at",
              width: 140,
              render: (_, row) => formatMoment(row.at, CAMPUS_TIME_ZONE),
            },
            { title: "谁改的", dataIndex: "actorName", width: 120 },
            {
              title: "做了什么",
              dataIndex: "action",
              width: 100,
              render: (_, row) => auditAction(row.action),
            },
            { title: "对象", dataIndex: "target", width: 140 },
            { title: "改了哪些", dataIndex: "summary" },
          ]}
        />
      )}
    </AdminFrame>
  );
}
