import { Button, Table, Tag } from "antd";
import type { ReactNode } from "react";
import type { Booking } from "./api";
import { formatBookingTime, STATUS_LABEL } from "./bookings.model";

export function BookingTable({
  bookings,
  action,
}: {
  bookings: Booking[];
  action: (booking: Booking) => ReactNode;
}) {
  return (
    <Table
      rowKey="id"
      size="small"
      pagination={false}
      scroll={{ x: 720 }}
      dataSource={bookings}
      columns={[
        { title: "教室", dataIndex: "roomId" },
        {
          title: "时段",
          render: (_, b) => `${formatBookingTime(b.from)} 至 ${formatBookingTime(b.to)}`,
        },
        { title: "用途", dataIndex: "purpose" },
        { title: "人数", dataIndex: "attendees" },
        {
          title: "状态",
          render: (_, b) => (
            <Tag color={STATUS_LABEL[b.status].color}>{STATUS_LABEL[b.status].text}</Tag>
          ),
        },
        {
          title: "审批进度",
          render: (_, b) =>
            b.status === "PENDING" ? `${b.currentLevel} / ${b.requiredLevels}` : "—",
        },
        { title: "操作", render: (_, b) => action(b) },
      ]}
    />
  );
}

export function QueryState({
  pending,
  error,
  empty,
  retry,
  children,
}: {
  pending: boolean;
  error: boolean;
  empty: boolean;
  retry: () => void;
  children: ReactNode;
}) {
  if (pending)
    return (
      <p className="state" role="status">
        正在加载申请…
      </p>
    );
  if (error)
    return (
      <p className="state" data-kind="error" role="alert">
        加载失败。{" "}
        <Button size="small" onClick={retry}>
          重试
        </Button>
      </p>
    );
  if (empty) return <p className="state">暂无申请。</p>;
  return <>{children}</>;
}
