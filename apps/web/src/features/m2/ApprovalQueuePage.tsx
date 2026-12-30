import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp, Button, Form, Input, Modal, Space } from "antd";
import { useState } from "react";
import { useSession } from "../../lib/app-context";
import { useMyPermissions } from "../../lib/useMyPermissions";
import { type DecisionInput, decideBooking, fetchPending } from "./api";
import { BookingHeading } from "./BookingsPage";
import { BookingTable, QueryState } from "./BookingTable";
import { bookingError, canDecide, decisionInput } from "./bookings.model";

export function ApprovalQueuePage() {
  const { message } = AntApp.useApp();
  const client = useQueryClient();
  const user = useSession()?.user;
  const userId = user?.sub;
  const mine = useMyPermissions();
  const allowed = canDecide(mine.permissions);
  const query = useQuery({
    queryKey: ["m2", userId, "pending"],
    queryFn: fetchPending,
    enabled: allowed,
  });
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [form] = Form.useForm<{ comment: string }>();
  const decide = useMutation({
    mutationFn: ({ id, input }: { id: string; input: DecisionInput }) => decideBooking(id, input),
    onSuccess: () => {
      message.success("审批已提交");
      setRejectId(null);
      form.resetFields();
      void client.invalidateQueries({ queryKey: ["m2", userId] });
    },
    onError: (error) => {
      message.error(bookingError(error));
      void client.invalidateQueries({ queryKey: ["m2", userId] });
    },
  });
  if (mine.ready && !allowed)
    return (
      <section>
        <BookingHeading title="审批工作台" />
        <p className="state" role="alert">
          当前账号无权处理审批。
        </p>
      </section>
    );
  return (
    <section className="booking-page">
      <BookingHeading title="审批工作台" />
      <div className="booking-panel">
        <h2>待审批申请</h2>
        <QueryState
          pending={query.isPending}
          error={query.isError}
          empty={query.data?.length === 0}
          retry={() => void query.refetch()}
        >
          <BookingTable
            bookings={query.data ?? []}
            action={(booking) => (
              <Space>
                <Button
                  size="small"
                  type="primary"
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ id: booking.id, input: { decision: "APPROVED" } })}
                >
                  批准
                </Button>
                <Button
                  size="small"
                  danger
                  disabled={decide.isPending}
                  onClick={() => {
                    form.resetFields();
                    setRejectId(booking.id);
                  }}
                >
                  驳回
                </Button>
              </Space>
            )}
          />
        </QueryState>
      </div>
      <Modal
        title="驳回申请"
        open={Boolean(rejectId)}
        footer={null}
        onCancel={() => {
          if (!decide.isPending) setRejectId(null);
        }}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={({ comment }) => {
            const input = decisionInput("REJECTED", comment);
            if (rejectId && input) decide.mutate({ id: rejectId, input });
          }}
        >
          <Form.Item
            name="comment"
            label="驳回意见"
            rules={[{ required: true, whitespace: true, message: "请填写驳回意见" }]}
          >
            <Input.TextArea rows={3} />
          </Form.Item>
          <Button type="primary" danger htmlType="submit" loading={decide.isPending}>
            确认驳回
          </Button>
        </Form>
      </Modal>
    </section>
  );
}
