import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { App as AntApp, Button, Form, Input, InputNumber, Select } from "antd";
import { useNavigate } from "react-router";
import { useSession } from "../../lib/app-context";
import { useMyPermissions } from "../../lib/useMyPermissions";
import { fetchRooms } from "../m1/api";
import { type BookingInput, submitBooking } from "./api";
import { BookingHeading } from "./BookingsPage";
import { bookingError, bookingTimes, canSubmit } from "./bookings.model";

export function BookingFormPage() {
  const { message } = AntApp.useApp();
  const client = useQueryClient();
  const navigate = useNavigate();
  const user = useSession()?.user;
  const userId = user?.sub;
  const mine = useMyPermissions();
  const allowed = canSubmit(mine.permissions);
  const rooms = useQuery({
    queryKey: ["m1", "booking-room-options", userId],
    queryFn: () => fetchRooms({}),
    enabled: allowed,
  });
  const submit = useMutation({
    mutationFn: (input: BookingInput) => submitBooking(input),
    onSuccess: () => {
      message.success("申请已提交");
      void client.invalidateQueries({ queryKey: ["m2", userId] });
      navigate("/m2");
    },
    onError: (error) => message.error(bookingError(error)),
  });
  if (mine.ready && !allowed)
    return (
      <section>
        <BookingHeading title="新建申请" />
        <p className="state" role="alert">
          当前账号无权提交申请。
        </p>
      </section>
    );
  return (
    <section className="booking-page">
      <BookingHeading title="新建申请" />
      <div className="booking-panel booking-form">
        {rooms.isPending ? (
          <p className="state" role="status">
            正在加载教室…
          </p>
        ) : null}
        {rooms.isError ? (
          <p className="state" role="alert">
            教室加载失败。 <Button onClick={() => void rooms.refetch()}>重试</Button>
          </p>
        ) : null}
        {rooms.data?.length === 0 ? <p className="state">暂无可选教室。</p> : null}
        <Form
          layout="vertical"
          onFinish={(values: {
            roomId: string;
            from: string;
            to: string;
            purpose: string;
            attendees: number;
          }) => {
            const times = bookingTimes(values.from, values.to);
            if (!times) {
              message.error("结束时间必须晚于开始时间。");
              return;
            }
            submit.mutate({ ...values, ...times, purpose: values.purpose.trim() });
          }}
        >
          <Form.Item name="roomId" label="教室" rules={[{ required: true, message: "请选择教室" }]}>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="选择教室"
              loading={rooms.isPending}
              disabled={!rooms.data?.length}
              options={(rooms.data ?? [])
                .filter((r) => r.isActive)
                .map((r) => ({ value: r.id, label: `${r.code} · ${r.name}（${r.seatCount} 座）` }))}
            />
          </Form.Item>
          <Form.Item name="from" label="开始时间（北京时间）" rules={[{ required: true }]}>
            <Input type="datetime-local" />
          </Form.Item>
          <Form.Item
            name="to"
            label="结束时间（北京时间）"
            dependencies={["from"]}
            rules={[
              { required: true },
              ({ getFieldValue }) => ({
                validator: (_, value: string) =>
                  !value || !getFieldValue("from") || bookingTimes(getFieldValue("from"), value)
                    ? Promise.resolve()
                    : Promise.reject(new Error("结束时间必须晚于开始时间")),
              }),
            ]}
          >
            <Input type="datetime-local" />
          </Form.Item>
          <Form.Item name="purpose" label="用途" rules={[{ required: true, whitespace: true }]}>
            <Input.TextArea rows={3} />
          </Form.Item>
          <Form.Item
            name="attendees"
            label="人数"
            rules={[{ required: true, type: "integer", min: 1, message: "请输入正整数" }]}
          >
            <InputNumber min={1} precision={0} />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            loading={submit.isPending}
            disabled={!rooms.data?.some((r) => r.isActive)}
          >
            提交申请
          </Button>
        </Form>
      </div>
    </section>
  );
}
