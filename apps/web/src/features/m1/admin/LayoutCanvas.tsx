import type { KeyboardEvent, PointerEvent } from "react";
import { useRef } from "react";
import { minMapWidthPx, outletKindLabel, roomViewBox, SEAT_SIZE } from "../seat-map.model";
import type { Draft, Selection, Size } from "./layout-editor.model";

interface LayoutCanvasProps {
  name: string;
  size: Size;
  draft: Draft;
  selection: Selection;
  /** Codes of seats and outlets that break a rule; drawn with a warning outline. */
  faulty: ReadonlySet<string>;
  /** Keys of seats an outlet reaches. */
  powered: ReadonlySet<string>;
  zoom: number;
  onSelect: (selection: Selection) => void;
  /** Called while dragging with the pointer's position in grid units (not yet snapped). */
  onDrag: (selection: NonNullable<Selection>, x: number, y: number) => void;
  /** Arrow keys move by one unit (two with Shift), Delete removes, Escape lets go. */
  onNudge: (selection: NonNullable<Selection>, dx: number, dy: number) => void;
  onRemove: (selection: NonNullable<Selection>) => void;
}

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * The floor plan being edited (REQ-M1-10), drawn like the students' plan: desks with chairs,
 * outlets with the circle they reach. Every seat and outlet is a button: drag it with a mouse,
 * finger or pen, or focus it and use the arrow keys.
 */
export function LayoutCanvas({
  name,
  size,
  draft,
  selection,
  faulty,
  powered,
  zoom,
  onSelect,
  onDrag,
  onNudge,
  onRemove,
}: LayoutCanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef<NonNullable<Selection> | null>(null);

  const toGrid = (event: PointerEvent) => {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return null;
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  };
  const grab = (target: NonNullable<Selection>) => (event: PointerEvent<SVGGElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    onSelect(target);
    dragging.current = target;
    svgRef.current?.setPointerCapture?.(event.pointerId);
  };
  const keys = (target: NonNullable<Selection>) => (event: KeyboardEvent<SVGGElement>) => {
    const arrow = ARROWS[event.key];
    if (arrow) {
      event.preventDefault();
      const step = event.shiftKey ? 2 : 1;
      onSelect(target);
      onNudge(target, arrow[0] * step, arrow[1] * step);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(target);
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      onRemove(target);
    } else if (event.key === "Escape") {
      onSelect(null);
    }
  };
  const isSelected = (kind: "seat" | "outlet", key: string) =>
    selection?.kind === kind && selection.key === key;

  return (
    <div className="seat-map__viewport layout-canvas" data-testid="layout-canvas">
      {/* biome-ignore lint/a11y/useSemanticElements: an SVG root cannot be a fieldset; the group names the draggable items. */}
      <svg
        ref={svgRef}
        className="seat-map__svg layout-canvas__svg"
        viewBox={roomViewBox(size)}
        style={{
          width: `${zoom * 100}%`,
          minWidth: minMapWidthPx(size),
          maxHeight: zoom === 1 ? "min(70vh, 680px)" : undefined,
        }}
        role="group"
        aria-label={`${name} 平面图编辑：${draft.seats.length} 个座位，${draft.outlets.length} 个插座`}
        onPointerMove={(event) => {
          const target = dragging.current;
          const point = target ? toGrid(event) : null;
          if (target && point) onDrag(target, point.x, point.y);
        }}
        onPointerUp={() => {
          dragging.current = null;
        }}
        onPointerCancel={() => {
          dragging.current = null;
        }}
      >
        <defs>
          <radialGradient id="m1-power-halo">
            <stop offset="0%" stopColor="oklch(74% 0.13 70)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="oklch(74% 0.13 70)" stopOpacity={0} />
          </radialGradient>
          <pattern id="layout-grid" width={1} height={1} patternUnits="userSpaceOnUse">
            <path d="M 1 0 L 0 0 0 1" className="layout-canvas__grid-line" />
          </pattern>
        </defs>
        <rect
          className="seat-map__floor"
          x={0}
          y={0}
          width={size.width}
          height={size.height}
          rx={0.4}
          onPointerDown={() => onSelect(null)}
        />
        <rect
          className="layout-canvas__grid"
          x={0}
          y={0}
          width={size.width}
          height={size.height}
          pointerEvents="none"
        />

        <g className="seat-map__ranges" pointerEvents="none">
          {draft.outlets.map((o) => (
            <circle
              key={o.key}
              cx={o.x}
              cy={o.y}
              r={o.range}
              data-selected={isSelected("outlet", o.key)}
            />
          ))}
        </g>

        <g className="seat-map__seats">
          {draft.seats.map((s) => {
            const target = { kind: "seat" as const, key: s.key };
            const hasPower = powered.has(s.key);
            return (
              // biome-ignore lint/a11y/useSemanticElements: SVG has no <button>; the <g> carries role, tabIndex and key handling.
              <g
                key={s.key}
                className="seat-map__seat layout-canvas__item"
                data-seat-code={s.code}
                data-retired={s.isActive ? undefined : "true"}
                data-power={hasPower}
                data-selected={isSelected("seat", s.key)}
                data-faulty={faulty.has(s.code) || undefined}
                transform={`translate(${s.x - SEAT_SIZE / 2} ${s.y - SEAT_SIZE / 2})`}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected("seat", s.key)}
                aria-label={`座位 ${s.code}，位置 ${s.x}, ${s.y}${s.isActive ? "" : "，已停用"}${hasPower ? "，有电" : ""}。拖动或用方向键移动`}
                onPointerDown={grab(target)}
                onKeyDown={keys(target)}
              >
                <rect width={SEAT_SIZE} height={SEAT_SIZE} rx={0.32} />
                <path
                  className="seat-map__chair"
                  d={`M${SEAT_SIZE * 0.32} ${SEAT_SIZE + 0.2} H${SEAT_SIZE * 0.68}`}
                />
                {hasPower ? (
                  <circle
                    className="seat-map__power-dot"
                    cx={SEAT_SIZE - 0.22}
                    cy={0.22}
                    r={0.09}
                  />
                ) : null}
                <text x={SEAT_SIZE / 2} y={SEAT_SIZE / 2}>
                  {s.code}
                </text>
              </g>
            );
          })}
        </g>

        <g className="seat-map__outlets">
          {draft.outlets.map((o) => {
            const target = { kind: "outlet" as const, key: o.key };
            return (
              // biome-ignore lint/a11y/useSemanticElements: SVG has no <button>; the <g> carries role, tabIndex and key handling.
              <g
                key={o.key}
                className="seat-map__outlet layout-canvas__item"
                data-outlet-code={o.code}
                data-outlet-kind={o.kind}
                data-selected={isSelected("outlet", o.key)}
                data-faulty={faulty.has(o.code) || undefined}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected("outlet", o.key)}
                aria-label={`${outletKindLabel(o.kind)} ${o.code}，位置 ${o.x}, ${o.y}，覆盖 ${o.range} 格。拖动或用方向键移动`}
                onPointerDown={grab(target)}
                onKeyDown={keys(target)}
              >
                <circle className="layout-canvas__handle" cx={o.x} cy={o.y} r={0.55} />
                <circle cx={o.x} cy={o.y} r={0.32} />
                <text x={o.x} y={o.y}>
                  ⚡
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
