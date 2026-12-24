import "./admin.css";
import type { Permission } from "@campus/contracts";
import type { ReactNode } from "react";
import { Link, Navigate, NavLink } from "react-router";
import { LoadError } from "../LoadError";
import { M1Page } from "../M1Page";
import { adminHome, NEED_LABEL, sectionsFor } from "./admin.model";
import { useMyPermissions } from "./useMyPermissions";

interface AdminFrameProps {
  title: ReactNode;
  lede?: ReactNode;
  /** Buttons on the right of the title. */
  actions?: ReactNode;
  /** What the caller must hold right now to use this page (TASK-040). */
  need: Permission;
  children: ReactNode;
}

/**
 * Frame of every M1 management page (TASK-014): the crumb back to booking, the page title and
 * the sections the caller may use. Callers without the permission see why instead of the page;
 * the server refuses them anyway, this only spares them a page of errors.
 */
export function AdminFrame({ title, lede, actions, need, children }: AdminFrameProps) {
  const mine = useMyPermissions();
  const allowed = mine.has(need);
  const blocked = !mine.ready ? (
    <p className="state">正在确认你的权限…</p>
  ) : mine.error ? (
    <LoadError what="你的权限" error={mine.error} onRetry={mine.refetch} />
  ) : allowed ? null : (
    <p className="state" role="alert">
      你没有"{NEED_LABEL[need]}"的权限。<Link to="/m1/rooms">回到自习室</Link>
    </p>
  );

  return (
    <M1Page labelledBy="admin-title" className="admin-page">
      <header className="m1-head">
        <div>
          <p className="m1-head__crumb">
            <Link to="/m1/rooms">自习座位预约</Link> · 管理
          </p>
          <h1 id="admin-title" className="m1-head__title">
            {mine.ready && !mine.error && !allowed ? "没有权限" : title}
          </h1>
          {allowed && lede ? <p className="m1-head__lede">{lede}</p> : null}
        </div>
        {allowed ? actions : null}
      </header>
      {blocked ?? (
        <>
          <nav className="admin-nav" aria-label="管理">
            {sectionsFor(mine.permissions).map((section) => (
              <NavLink key={section.to} to={section.to}>
                {section.label}
              </NavLink>
            ))}
          </nav>
          {children}
        </>
      )}
    </M1Page>
  );
}

/** /m1/admin: the first section the caller may use. */
export function AdminIndex() {
  const mine = useMyPermissions();
  if (!mine.ready) return null;
  const home = adminHome(mine.permissions);
  return <Navigate to={home ?? "/m1/rooms"} replace />;
}
