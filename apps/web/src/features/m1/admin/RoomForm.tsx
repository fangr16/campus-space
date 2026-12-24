import { ROOM_SIDE } from "@campus/contracts";
import { AutoComplete, Button, Form, Input, InputNumber, Radio, Select } from "antd";
import { clockOptions, type RoomFormValues } from "./admin.model";

const CODE_PATTERN = /^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/;
const CODE_HINT = "只用字母、数字和中间的短横线，例如 LIB-301";

interface RoomFormProps {
  initial: RoomFormValues;
  submitText: string;
  pending: boolean;
  /** Buildings and departments already in use, offered as suggestions. */
  buildings: string[];
  departments: string[];
  onSubmit: (values: RoomFormValues) => void;
  onCancel?: () => void;
}

const asOptions = (values: string[]) => values.map((value) => ({ value }));

/** A room's details (REQ-M1-02): what students see in the list and the hours they can book. */
export function RoomForm({
  initial,
  submitText,
  pending,
  buildings,
  departments,
  onSubmit,
  onCancel,
}: RoomFormProps) {
  const [form] = Form.useForm<RoomFormValues>();
  const scope = Form.useWatch("scope", form) ?? initial.scope;
  const hours = (current?: string) =>
    clockOptions(current).map((value) => ({ value, label: value }));

  return (
    <Form<RoomFormValues>
      form={form}
      layout="vertical"
      initialValues={initial}
      onFinish={onSubmit}
      requiredMark={false}
      className="room-form"
      data-testid="room-form"
    >
      <div className="room-form__grid">
        <Form.Item
          name="code"
          label="编号"
          extra="门牌上的编号，学生按它找自习室。"
          rules={[
            { required: true, whitespace: true, message: "请填编号" },
            { max: 20, message: "编号最多 20 个字符" },
            { pattern: CODE_PATTERN, message: CODE_HINT },
          ]}
        >
          <Input placeholder="例如 LIB-301" autoComplete="off" />
        </Form.Item>
        <Form.Item
          name="name"
          label="名称"
          rules={[
            { required: true, whitespace: true, message: "请填名称" },
            { max: 40, message: "名称最多 40 个字" },
          ]}
        >
          <Input placeholder="例如 图书馆三楼自习室" />
        </Form.Item>
        <Form.Item
          name="building"
          label="楼宇"
          rules={[
            { required: true, whitespace: true, message: "请填楼宇" },
            { max: 20, message: "楼宇最多 20 个字" },
          ]}
        >
          <AutoComplete options={asOptions(buildings)} placeholder="例如 图书馆" />
        </Form.Item>
        <Form.Item name="floor" label="楼层" rules={[{ required: true, message: "请填楼层" }]}>
          <InputNumber min={-5} max={60} precision={0} suffix="层" style={{ width: "100%" }} />
        </Form.Item>
        <Form.Item name="openFrom" label="几点开门" rules={[{ required: true }]}>
          <Select options={hours(initial.openFrom)} showSearch aria-label="几点开门" />
        </Form.Item>
        <Form.Item
          name="openTo"
          label="几点关门"
          dependencies={["openFrom"]}
          extra="已约好的预约不受影响，新的预约按这里的时间。"
          rules={[
            { required: true },
            ({ getFieldValue }) => ({
              validator: (_, value: string) =>
                value > getFieldValue("openFrom")
                  ? Promise.resolve()
                  : Promise.reject(new Error("关门要晚于开门")),
            }),
          ]}
        >
          <Select options={hours(initial.openTo)} showSearch aria-label="几点关门" />
        </Form.Item>
        <Form.Item name="scope" label="谁能用" className="room-form__wide">
          <Radio.Group
            options={[
              { value: "campus", label: "全校开放" },
              { value: "department", label: "只给一个院系" },
            ]}
          />
        </Form.Item>
        {scope === "department" ? (
          <Form.Item
            name="departmentId"
            label="院系代码"
            extra="和学生账号里的院系代码一致，例如 CS。"
            rules={[
              { required: true, whitespace: true, message: "请填院系代码" },
              { max: 20, message: "院系代码最多 20 个字符" },
              { pattern: CODE_PATTERN, message: CODE_HINT },
            ]}
          >
            <AutoComplete options={asOptions(departments)} placeholder="例如 CS" />
          </Form.Item>
        ) : null}
        <Form.Item
          name="width"
          label="平面图宽"
          extra="一格大约一张桌子宽。"
          rules={[{ required: true, message: "请填宽度" }]}
        >
          <InputNumber
            min={ROOM_SIDE.min}
            max={ROOM_SIDE.max}
            precision={0}
            suffix="格"
            style={{ width: "100%" }}
          />
        </Form.Item>
        <Form.Item name="height" label="平面图高" rules={[{ required: true, message: "请填高度" }]}>
          <InputNumber
            min={ROOM_SIDE.min}
            max={ROOM_SIDE.max}
            precision={0}
            suffix="格"
            style={{ width: "100%" }}
          />
        </Form.Item>
      </div>
      <div className="room-form__actions">
        {onCancel ? <Button onClick={onCancel}>取消</Button> : null}
        <Button type="primary" htmlType="submit" loading={pending}>
          {submitText}
        </Button>
      </div>
    </Form>
  );
}
