import type { AdminViolation } from "@campus/contracts";
import { MAX_VIOLATIONS_LISTED, Permission } from "@campus/contracts";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp, Button, Input, Modal, Select, Table } from "antd";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { useMyPermissions } from "../../../lib/useMyPermissions";
import { fetchSettings } from "../api";
import { LoadError } from "../LoadError";
import { formatWindow, parseFormSettings } from "../reservation.model";
import { AdminFrame } from "./AdminFrame";
import { describeAdminError, formatMoment, VIOLATION_READERS } from "./admin.model";
import { adminKeys, fetchAdminRooms, fetchViolations, voidViolations } from "./admin-api";
import {
  readViolationQuery,
  studentLabel,
  validReason,
  voidLabel,
  writeViolationQuery,
} from "./violations.model";

/**
 * No-shows for room managers and administrators (REQ-M1-06 item 11): find them by room, the
 * day the booking started or the student, then void the chosen ones with a reason, for example
 * every one in a room on the day its screen was broken. Voiding cannot be undone.
 */
export function AdminViolationsPage() {
  const queryClient = useQueryClient();
  const { message } = AntApp.useApp();
  const mine = useMyPermissions();
  const allowed = mine.hasAny(VIOLATION_READERS);
  const canVoid = mine.has(Permission.M1_VIOLATION_VOID);
  const [params, setParams] = useSearchParams();
  const query = readViolationQuery(params);
  const [chosen, setChosen] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");

  const rooms = useQuery({ queryKey: adminKeys.rooms, queryFn: fetchAdminRooms, enabled: allowed });
  const settings = useQuery({ queryKey: ["m1", "settings"], queryFn: fetchSettings });
  const timeZone = parseFormSettings(settings.data ?? []).timezone;
  const violations = useQuery({
    queryKey: adminKeys.violations(query),
    queryFn: () => fetchViolations(query),
    enabled: allowed,
    placeholderData: keepPreviousData,
  });
  const filter = (change: Parameters<typeof writeViolationQuery>[1]) => {
    setChosen([]);
    setParams((prev) => writeViolationQuery(prev, change), { replace: true });
  };
  const voiding = useMutation({
    mutationFn: () => voidViolations(chosen, reason.trim()),
    onSuccess: ({ voided }) => {
      const before = chosen.length - voided;
      message.success(
        `已作废 ${voided} 条违约，学生的违约次数不再算这些${before > 0 ? `；另有 ${before} 条之前已经作废过` : ""}`,
      );
      setChosen([]);
      setAsking(false);
      setReason("");
      void queryClient.invalidateQueries({ queryKey: ["m1", "admin", "violations"] });
    },
    onError: (error) => message.error(describeAdminError(error, "没有作废成功，请稍后再试")),
  });

  return (
    <AdminFrame
      title="违约记录"
      need={VIOLATION_READERS}
      lede="学生开始后 15 分钟没签到会被记一次违约。不是学生的原因（比如签到屏幕坏了）可以作废。"
    >
      <section className="m1-card admin-card violations">
        <div className="violations__filters">
          <Select
            allowClear
            placeholder="全部自习室"
            value={query.roomId}
            onChange={(roomId?: string) => filter({ roomId })}
            options={(rooms.data ?? []).map((r) => ({ value: r.id, label: `${r.code} ${r.name}` }))}
            aria-label="按自习室筛选"
            className="violations__room"
          />
          <Input
            type="date"
            value={query.day ?? ""}
            onChange={(event) => filter({ day: event.target.value })}
            aria-label="按日期筛选"
            className="violations__day"
          />
          <Input.Search
            allowClear
            defaultValue={query.student}
            placeholder="学号或姓名"
            onSearch={(student) => filter({ student })}
            aria-label="按学生筛选"
            className="violations__student"
          />
          {canVoid ? (
            <Button
              type="primary"
              danger
              disabled={chosen.length === 0}
              onClick={() => setAsking(true)}
              data-testid="void-chosen"
            >
              作废所选{chosen.length > 0 ? `（${chosen.length} 条）` : ""}
            </Button>
          ) : null}
        </div>
        <p className="violations__note">
          最多列出最近 {MAX_VIOLATIONS_LISTED} 条。按日期找的是那天开始的预约。
        </p>
        {(violations.data?.length ?? 0) >= MAX_VIOLATIONS_LISTED ? (
          <p className="item-panel__warn" role="status">
            只列出了最近 {MAX_VIOLATIONS_LISTED} 条，可能还有更早的。按自习室或日期缩小范围再看。
          </p>
        ) : null}

        {violations.isError ? (
          <LoadError
            what="违约记录"
            error={violations.error}
            onRetry={() => violations.refetch()}
          />
        ) : (
          <Table<AdminViolation>
            rowKey="id"
            size="middle"
            loading={violations.isFetching}
            dataSource={violations.data ?? []}
            pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
            scroll={{ x: 760 }}
            locale={{ emptyText: "没有符合条件的违约记录" }}
            rowSelection={
              canVoid
                ? {
                    selectedRowKeys: chosen,
                    onChange: (keys) => setChosen(keys.map(String)),
                    getCheckboxProps: (row) => ({
                      disabled: row.voided !== null,
                      "aria-label": `选择 ${studentLabel(row)} 的违约`,
                    }),
                  }
                : undefined
            }
            columns={[
              {
                title: "预约时间",
                key: "window",
                render: (_, row) => formatWindow(row.from, row.to, timeZone),
              },
              {
                title: "自习室",
                key: "seat",
                render: (_, row) => `${row.roomName} ${row.seatCode} 号座`,
              },
              { title: "学生", key: "student", render: (_, row) => studentLabel(row) },
              {
                title: "记违约",
                key: "occurredAt",
                render: (_, row) => formatMoment(row.occurredAt, timeZone),
              },
              {
                title: "状态",
                key: "status",
                render: (_, row) => (
                  <span className="violations__status" data-voided={row.voided !== null}>
                    {voidLabel(row, timeZone)}
                  </span>
                ),
              },
            ]}
          />
        )}
      </section>

      <Modal
        open={asking}
        title={`作废 ${chosen.length} 条违约`}
        okText="作废"
        okButtonProps={{ danger: true, disabled: !validReason(reason), loading: voiding.isPending }}
        cancelText="不作废"
        onOk={() => voiding.mutate()}
        onCancel={() => setAsking(false)}
      >
        <p>作废后这些违约不再算进学生的违约次数，不能撤销。请写明原因，其他管理员能看到。</p>
        <Input.TextArea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={200}
          showCount
          autoSize={{ minRows: 2, maxRows: 4 }}
          placeholder="例如：12 月 20 日签到屏幕故障，学生无法签到"
          aria-label="作废原因"
        />
      </Modal>
    </AdminFrame>
  );
}
