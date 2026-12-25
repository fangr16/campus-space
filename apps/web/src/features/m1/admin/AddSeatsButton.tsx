import { SEAT_MIN_GAP } from "@campus/contracts";
import { Button, InputNumber, Popover } from "antd";
import { useState } from "react";
import { Labeled } from "./Labeled";
import type { Size } from "./layout-editor.model";

export interface SeatBlock {
  rows: number;
  columns: number;
  x: number;
  y: number;
  gap: number;
}

interface AddSeatsButtonProps {
  size: Size;
  /** Where the block starts unless the manager changes it. */
  start: { x: number; y: number };
  onAdd: (block: SeatBlock) => void;
}

interface FieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

function Field({ label, value, min, max, onChange }: FieldProps) {
  return (
    <Labeled label={label} className="add-seats__field">
      {(id) => (
        <InputNumber
          id={id}
          value={value}
          min={min}
          max={max}
          precision={0}
          onChange={(next) => next !== null && onChange(next)}
        />
      )}
    </Labeled>
  );
}

/** Lays out a whole block of desks at once: rows × columns, evenly spaced. */
export function AddSeatsButton({ size, start, onAdd }: AddSeatsButtonProps) {
  const [open, setOpen] = useState(false);
  const [block, setBlock] = useState<SeatBlock>({
    rows: 2,
    columns: 4,
    gap: SEAT_MIN_GAP,
    ...start,
  });
  const set = (patch: Partial<SeatBlock>) => setBlock((current) => ({ ...current, ...patch }));
  const reach = (side: number) => Math.max(1, Math.floor((side - 2) / block.gap) + 1);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) set(start);
        setOpen(next);
      }}
      trigger="click"
      title="加一片座位"
      content={
        <div className="add-seats" data-testid="add-seats">
          <div className="add-seats__grid">
            <Field
              label="几排"
              value={block.rows}
              min={1}
              max={reach(size.height)}
              onChange={(rows) => set({ rows })}
            />
            <Field
              label="每排几个"
              value={block.columns}
              min={1}
              max={reach(size.width)}
              onChange={(columns) => set({ columns })}
            />
            <Field
              label="从横向"
              value={block.x}
              min={1}
              max={size.width - 1}
              onChange={(x) => set({ x })}
            />
            <Field
              label="从纵向"
              value={block.y}
              min={1}
              max={size.height - 1}
              onChange={(y) => set({ y })}
            />
            <Field
              label="间隔几格"
              value={block.gap}
              min={SEAT_MIN_GAP}
              max={6}
              onChange={(gap) => set({ gap })}
            />
          </div>
          <p className="add-seats__note">
            共 {block.rows * block.columns} 个；放不下或和已有座位挨着的位置会跳过。
          </p>
          <Button
            type="primary"
            block
            onClick={() => {
              onAdd(block);
              setOpen(false);
            }}
          >
            加上这些座位
          </Button>
        </div>
      }
    >
      <Button>加一片座位</Button>
    </Popover>
  );
}
