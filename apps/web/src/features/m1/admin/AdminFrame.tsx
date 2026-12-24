import "./admin.css";
import type { ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { useSession } from "../../../lib/app-context";
import { M1Page } from "../M1Page";
import { canEditRules, canManageRooms } from "./admin.model";

interface AdminFrameProps {
  title: ReactNode;
  lede?: ReactNode;
  /** Buttons on the right of the title. */
  actions?: ReactNode;
  /** Booking rules are for system administrators only. */
  adminOnly?: boolean;
  children: ReactNode;
}

/**
 * Frame of every M1 management page (TASK-014): the crumb back to booking, the page title and
 * the management sections. Callers without the role see why instead of the page; the server
 * refuses them anyway, this only spares them a page of errors.
 */
export function AdminFrame({ title, lede, actions, adminOnly = false, children }: AdminFrameProps) {
  const roles = useSession()?.user.roles ?? [];
  const allowed = adminOnly ? canEditRules(roles) : canManageRooms(roles);

  return (
    <M1Page labelledBy="admin-title" className="admin-page">
      <header className="m1-head">
        <div>
          <p className="m1-head__crumb">
            <Link to="/m1/rooms">自习座位预约</Link> · 管理
          </p>
          <h1 id="admin-title" className="m1-head__title">
            {allowed ? title : "没有权限"}
          </h1>
          {allowed && lede ? <p className="m1-head__lede">{lede}</p> : null}
        </div>
        {allowed ? actions : null}
      </header>
      {allowed ? (
        <>
          <nav className="admin-nav" aria-label="管理">
            <NavLink to="/m1/admin/rooms">自习室</NavLink>
            <NavLink to="/m1/admin/violations">违约记录</NavLink>
            {canEditRules(roles) ? <NavLink to="/m1/admin/settings">预约规则</NavLink> : null}
          </nav>
          {children}
        </>
      ) : (
        <p className="state" role="alert">
          {adminOnly
            ? "只有系统管理员能改预约规则。"
            : "只有教室管理员和系统管理员能进入管理页面。"}
          <Link to="/m1/rooms">回到自习室</Link>
        </p>
      )}
    </M1Page>
  );
}
