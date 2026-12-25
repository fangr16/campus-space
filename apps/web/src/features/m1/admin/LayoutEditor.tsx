import type { AdminRoomChange, AdminRoomDetail, LayoutProblem } from "@campus/contracts";
import { useMutation } from "@tanstack/react-query";
import { App as AntApp, Button, Popconfirm } from "antd";
import { useEffect, useMemo, useState } from "react";
import { stepZoom, ZOOM_LEVELS } from "../seat-map.model";
import { AddSeatsButton } from "./AddSeatsButton";
import {
  describeAdminError,
  describeChange,
  describeProblem,
  isStale,
  refusedProblem,
} from "./admin.model";
import { saveLayout } from "./admin-api";
import { ItemPanel } from "./ItemPanel";
import { LayoutCanvas } from "./LayoutCanvas";
import { dropDraft, keepDraft, sessionDrafts, takeDraft } from "./layout-draft.model";
import {
  addOutlet,
  addSeat,
  addSeats,
  type Draft,
  type DraftOutlet,
  type DraftSeat,
  faultyCodes,
  freeSpot,
  fromDetail,
  layoutProblems,
  moveBy,
  moveTo,
  poweredSeats,
  removeItem,
  retirements,
  type Selection,
  sameLayout,
  selected,
  tally,
  toLayoutRequest,
  updateOutlet,
  updateSeat,
} from "./layout-editor.model";

interface LayoutEditorProps {
  detail: AdminRoomDetail;
  onSaved: (change: AdminRoomChange) => void;
  /** Tells the page while there are unsaved changes, so it can hold back other edits. */
  onDirtyChange: (dirty: boolean) => void;
  /** Someone else saved first; the page reloads the room, dropping this draft. */
  onReload: () => void;
}

/**
 * Floor-plan editor (REQ-M1-10, TASK-014). Changes stay in a draft until "保存平面图" sends the
 * whole plan; rules shared with the server are checked as the manager works. The page remounts
 * it whenever the room's version changes, which starts a fresh draft. An unsaved draft is kept in
 * this tab, so leaving the page and coming back (or reloading) continues it.
 */
export function LayoutEditor({ detail, onSaved, onDirtyChange, onReload }: LayoutEditorProps) {
  const { message } = AntApp.useApp();
  const size = { width: detail.room.width, height: detail.room.height };
  const stored = useMemo(() => fromDetail(detail), [detail]);
  const roomId = detail.room.id;
  const version = detail.room.version;
  const drafts = useMemo(sessionDrafts, []);
  const [waiting] = useState(() => takeDraft(drafts, roomId, version));
  const [draft, setDraft] = useState<Draft>(() =>
    waiting?.kind === "draft" ? waiting.draft : stored,
  );
  const [selection, setSelection] = useState<Selection>(null);
  const [zoom, setZoom] = useState(1);
  const [refused, setRefused] = useState<LayoutProblem | null>(null);
  const [stale, setStale] = useState(false);

  const dirty = !sameLayout(stored, draft);
  const problems = layoutProblems(draft, size);
  const faulty = faultyCodes(refused ? [...problems, refused] : problems);
  const powered = poweredSeats(draft);
  const counts = tally(draft);
  const retiring = retirements(stored, draft);
  const item = selected(draft, selection);

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useEffect(() => {
    if (dirty) keepDraft(drafts, roomId, version, draft);
    else dropDraft(drafts, roomId);
  }, [dirty, draft, drafts, roomId, version]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // While a save is on its way the draft is frozen: the editor restarts from what was saved.
  const change = (next: (current: Draft) => Draft) => {
    if (save.isPending) return;
    setRefused(null);
    setDraft(next);
  };
  const place = (added: { draft: Draft; selection: Selection } | null, full: string) => {
    if (!added) {
      message.warning(full);
      return;
    }
    change(() => added.draft);
    setSelection(added.selection);
  };
  const remove = (target: Selection) => {
    change((current) => removeItem(current, target));
    setSelection(null);
  };

  const save = useMutation({
    mutationFn: () => saveLayout(detail.room.id, toLayoutRequest(draft, detail.room.version)),
    onSuccess: (saved) => {
      dropDraft(drafts, roomId);
      message.success(describeChange(saved) ?? "平面图已保存，学生马上能看到");
      onSaved(saved);
    },
    onError: (error) => {
      if (isStale(error)) {
        setStale(true);
        return;
      }
      setRefused(refusedProblem(error));
      message.error(describeAdminError(error, "平面图没有保存成功，请稍后再试"));
    },
  });

  const saveButton = (
    <Button
      type="primary"
      loading={save.isPending}
      disabled={!dirty || problems.length > 0 || stale}
      onClick={retiring.bookings > 0 ? undefined : () => save.mutate()}
      data-testid="save-layout"
    >
      保存平面图
    </Button>
  );

  return (
    <section className="layout-editor m1-card" aria-labelledby="layout-title">
      <div className="layout-editor__head">
        <h2 id="layout-title" className="layout-editor__title">
          平面图
        </h2>
        <p className="layout-editor__tally" data-testid="layout-tally">
          {size.width} × {size.height} 格 · 座位 <b className="m1-num">{counts.active}</b>
          {counts.retired > 0 ? `（另有 ${counts.retired} 个停用）` : ""} · 插座{" "}
          <b className="m1-num">{counts.outlets}</b> · 有电的座位{" "}
          <b className="m1-num">{counts.powered}</b>
        </p>
      </div>

      <div className="layout-editor__tools" role="toolbar" aria-label="平面图工具">
        <Button
          disabled={save.isPending}
          onClick={() => place(addSeat(draft, size), "放不下新座位了，先把平面图放大")}
        >
          加一个座位
        </Button>
        <AddSeatsButton
          size={size}
          start={freeSpot(draft, size) ?? { x: 2, y: 2 }}
          onAdd={(block) => {
            const added = addSeats(draft, size, block);
            place(added, "");
            if (added.skipped > 0) message.info(`跳过了 ${added.skipped} 个放不下或挨得太近的位置`);
          }}
        />
        <Button
          disabled={save.isPending}
          onClick={() => place(addOutlet(draft, size, "FIXED"), "插座已经到上限了")}
        >
          加墙上插座
        </Button>
        <Button
          disabled={save.isPending}
          onClick={() => place(addOutlet(draft, size, "RAIL"), "插座已经到上限了")}
        >
          加导轨插座
        </Button>
        <span className="layout-editor__zoom">
          <Button
            aria-label="缩小"
            disabled={zoom === ZOOM_LEVELS[0]}
            onClick={() => setZoom((z) => stepZoom(z, -1))}
          >
            −
          </Button>
          <Button
            aria-label="放大"
            disabled={zoom === ZOOM_LEVELS.at(-1)}
            onClick={() => setZoom((z) => stepZoom(z, 1))}
          >
            ＋
          </Button>
        </span>
      </div>

      {stale ? (
        <p className="state" data-kind="error" role="alert">
          <span>别人刚改过这间自习室，你这次的改动没有保存。</span>
          <Button
            size="small"
            onClick={() => {
              dropDraft(drafts, roomId);
              onReload();
            }}
          >
            重新加载（放弃我的改动）
          </Button>
        </p>
      ) : null}
      {waiting?.kind === "draft" && dirty ? (
        <p className="item-panel__warn" role="status">
          接着你上次没保存的改动。改好后记得点"保存平面图"。
        </p>
      ) : null}
      {waiting?.kind === "outdated" ? (
        <p className="item-panel__warn" role="status">
          你上次没保存的改动已经作废：这间自习室后来被别人改过。
        </p>
      ) : null}
      <p className="m1-sr-only" aria-live="polite">
        {item
          ? `${selection?.kind === "seat" ? "座位" : "插座"} ${item.code}，位置 ${item.x}, ${item.y}`
          : ""}
      </p>

      <div className="layout-editor__body">
        <LayoutCanvas
          name={detail.room.name}
          size={size}
          draft={draft}
          selection={selection}
          faulty={faulty}
          powered={powered}
          zoom={zoom}
          onSelect={setSelection}
          onDrag={(target, x, y) => change((current) => moveTo(current, target, x, y, size))}
          onNudge={(target, dx, dy) => change((current) => moveBy(current, target, dx, dy, size))}
          onRemove={remove}
        />
        <ItemPanel
          size={size}
          seat={selection?.kind === "seat" ? (item as DraftSeat | null) : null}
          outlet={selection?.kind === "outlet" ? (item as DraftOutlet | null) : null}
          wasActive={stored.seats.some((s) => s.key === selection?.key && s.isActive)}
          onSeat={(patch) =>
            selection && change((current) => updateSeat(current, selection.key, patch))
          }
          onOutlet={(patch) =>
            selection && change((current) => updateOutlet(current, selection.key, patch))
          }
          onRemove={() => remove(selection)}
        />
      </div>

      {problems.length > 0 || refused ? (
        <ul className="layout-editor__problems" role="alert" data-testid="layout-problems">
          {(refused ? [...problems, refused] : problems).map((problem) => (
            <li key={`${problem.rule}:${problem.codes.join()}`}>{describeProblem(problem)}</li>
          ))}
        </ul>
      ) : null}

      <div className="layout-editor__foot">
        <p className="layout-editor__status" aria-live="polite">
          {dirty ? "有没保存的改动" : "和学生看到的一样"}
        </p>
        <Popconfirm
          title="放弃这次的改动？"
          okText="放弃"
          cancelText="继续改"
          disabled={!dirty}
          onConfirm={() => {
            change(() => stored);
            setSelection(null);
          }}
        >
          <Button disabled={!dirty}>放弃改动</Button>
        </Popconfirm>
        {retiring.bookings > 0 ? (
          <Popconfirm
            title={`停用 ${retiring.seats} 个座位`}
            description={`会取消 ${retiring.bookings} 条还没结束的预约（包括正在进行的），学生会收到站内消息，不记违约。`}
            okText="保存并取消这些预约"
            cancelText="再想想"
            onConfirm={() => save.mutate()}
          >
            {saveButton}
          </Popconfirm>
        ) : (
          saveButton
        )}
      </div>
    </section>
  );
}
