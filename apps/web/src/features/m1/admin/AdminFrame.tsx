import "./admin.css";
import type { ReactNode } from "react";
import { Link, Navigate } from "react-router";
import { useMyPermissions } from "../../../lib/useMyPermissions";
import { LoadError } from "../LoadError";
import { M1Page } from "../M1Page";
import { ADMIN_SECTIONS, adminHome, type Need, needLabel, needList } from "./admin.model";

interface AdminFrameProps {
  title: ReactNode;
  lede?: ReactNode;
  /** Buttons on the right of the title. */
  actions?: ReactNode;
  /** What the caller must hold right now to use this page; any one of several (REQ-X-07). */
  need: Need;
  children: ReactNode;
}

/**
 * Frame of every M1 management page (TASK-014): its group, the page title and its actions; the
 * M1 sidebar (TASK-085) leads between the sections. Callers without the permission see why
 * instead of the page; the server refuses them anyway, this only spares them a page of errors.
 */
export function AdminFrame({ title, lede, actions, need, children }: AdminFrameProps) {
  const mine = useMyPermissions();
  const allowed = mine.hasAny(needList(need));
  const blocked = !mine.ready ? (
    <p className="state">正在确认你的权限…</p>
  ) : mine.error ? (
    <LoadError what="你的权限" error={mine.error} onRetry={mine.refetch} />
  ) : allowed ? null : (
    <p className="state" role="alert">
      你没有"{needLabel(need)}"的权限。<Link to="/">回到工作台</Link>
    </p>
  );

  return (
    <M1Page labelledBy="admin-title" className="admin-page">
      <header className="m1-head">
        <div>
          <p className="m1-head__crumb">
            {ADMIN_SECTIONS.find((s) => needList(need).some((p) => s.need.includes(p)))?.group ===
            "system"
              ? "系统管理"
              : "自习室管理"}
          </p>
          <h1 id="admin-title" className="m1-head__title">
            {mine.ready && !mine.error && !allowed ? "没有权限" : title}
          </h1>
          {allowed && lede ? <p className="m1-head__lede">{lede}</p> : null}
        </div>
        {allowed ? actions : null}
      </header>
      {blocked ?? children}
    </M1Page>
  );
}

/** /m1/admin: the first section the caller may use, else the workbench. */
export function AdminIndex() {
  const mine = useMyPermissions();
  if (!mine.ready) return null;
  const home = adminHome(mine.permissions);
  return <Navigate to={home ?? "/"} replace />;
}
