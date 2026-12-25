import type { PowerOutletKind } from "@campus/contracts";
import { Button, Input, InputNumber, Segmented, Switch } from "antd";
import { outletKindLabel } from "../seat-map.model";
import { Labeled } from "./Labeled";
import {
  canRemoveSeat,
  type DraftOutlet,
  type DraftSeat,
  RANGE_LIMIT,
  type Size,
} from "./layout-editor.model";

interface ItemPanelProps {
  size: Size;
  seat: DraftSeat | null;
  outlet: DraftOutlet | null;
  /** Whether the selected seat is in use in the stored plan, to warn before retiring it. */
  wasActive: boolean;
  onSeat: (patch: Partial<DraftSeat>) => void;
  onOutlet: (patch: Partial<DraftOutlet>) => void;
  onRemove: () => void;
}

interface PositionProps {
  x: number;
  y: number;
  inset: number;
  size: Size;
  onChange: (point: { x?: number; y?: number }) => void;
}

function Position({ x, y, inset, size, onChange }: PositionProps) {
  return (
    <div className="item-panel__row">
      <Labeled label="横向位置" className="item-panel__field">
        {(id) => (
          <InputNumber
            id={id}
            value={x}
            min={inset}
            max={size.width - inset}
            precision={0}
            onChange={(value) => value !== null && onChange({ x: value })}
          />
        )}
      </Labeled>
      <Labeled label="纵向位置" className="item-panel__field">
        {(id) => (
          <InputNumber
            id={id}
            value={y}
            min={inset}
            max={size.height - inset}
            precision={0}
            onChange={(value) => value !== null && onChange({ y: value })}
          />
        )}
      </Labeled>
    </div>
  );
}

/** Edits the selected seat or outlet; with nothing selected it explains how the editor works. */
export function ItemPanel({
  size,
  seat,
  outlet,
  wasActive,
  onSeat,
  onOutlet,
  onRemove,
}: ItemPanelProps) {
  if (seat) {
    const retiring = wasActive && !seat.isActive && seat.booked > 0;
    return (
      <section className="item-panel" aria-label={`座位 ${seat.code}`} data-testid="item-panel">
        <h3 className="item-panel__title">座位 {seat.code}</h3>
        <Labeled label="座位编号" className="item-panel__field">
          {(id) => (
            <Input
              id={id}
              value={seat.code}
              maxLength={10}
              onChange={(event) => onSeat({ code: event.target.value.trim() })}
            />
          )}
        </Labeled>
        <Position x={seat.x} y={seat.y} inset={1} size={size} onChange={(point) => onSeat(point)} />
        <div className="item-panel__switch">
          <Switch
            checked={seat.isActive}
            onChange={(isActive) => onSeat({ isActive })}
            aria-label="学生能约这个座位"
          />
          <span aria-hidden="true">{seat.isActive ? "学生能约" : "已停用，学生看不到"}</span>
        </div>
        {retiring ? (
          <p className="item-panel__warn" role="status">
            保存后会取消这个座位 {seat.booked}{" "}
            条还没结束的预约（包括正在进行的），学生会收到站内消息，不记违约。
          </p>
        ) : null}
        {canRemoveSeat(seat) ? (
          <Button danger onClick={onRemove}>
            删除这个座位
          </Button>
        ) : (
          <p className="item-panel__note">这个座位被约过，只能停用，不能删除，历史记录要留着。</p>
        )}
      </section>
    );
  }

  if (outlet) {
    return (
      <section
        className="item-panel"
        aria-label={`${outletKindLabel(outlet.kind)} ${outlet.code}`}
        data-testid="item-panel"
      >
        <h3 className="item-panel__title">
          {outletKindLabel(outlet.kind)} {outlet.code}
        </h3>
        <Labeled label="插座编号" className="item-panel__field">
          {(id) => (
            <Input
              id={id}
              value={outlet.code}
              maxLength={10}
              onChange={(event) => onOutlet({ code: event.target.value.trim() })}
            />
          )}
        </Labeled>
        <Segmented<PowerOutletKind>
          block
          value={outlet.kind}
          onChange={(kind) => onOutlet({ kind })}
          options={[
            { value: "FIXED", label: "固定插座" },
            { value: "RAIL", label: "导轨插座" },
          ]}
          aria-label="插座类型"
        />
        <Labeled label="能覆盖多远" className="item-panel__field">
          {(id) => (
            <InputNumber
              id={id}
              value={outlet.range}
              min={1}
              max={RANGE_LIMIT}
              precision={0}
              suffix="格"
              onChange={(range) => range !== null && onOutlet({ range })}
            />
          )}
        </Labeled>
        <p className="item-panel__note">圈里的座位算"有电"，学生能按这个筛选。</p>
        <Position
          x={outlet.x}
          y={outlet.y}
          inset={0}
          size={size}
          onChange={(point) => onOutlet(point)}
        />
        <Button danger onClick={onRemove}>
          删除这个插座
        </Button>
      </section>
    );
  }

  return (
    <section className="item-panel" aria-label="怎么摆" data-testid="item-panel">
      <h3 className="item-panel__title">怎么摆</h3>
      <ul className="item-panel__tips">
        <li>拖动座位或插座换位置；选中后也能用方向键挪，按住 Shift 一次挪 2 格。</li>
        <li>点一下座位或插座，在这里改编号、停用或删除。</li>
        <li>插座的光圈是它能覆盖的范围，圈里的座位带小黄点，算"有电"。</li>
        <li>改完点"保存平面图"，学生马上能看到。</li>
      </ul>
    </section>
  );
}
