import { useQuery } from "@tanstack/react-query";
import { Button } from "antd";
import { useRef } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router";
import { authStore, useSession } from "../../lib/app-context";
import { fetchNotifications, notificationQueryKey } from "../notifications/api";
import { unreadBadgeText } from "../notifications/notifications.model";
import { VersionBar } from "./VersionBar";

const NAV = [
  { to: "/m1/rooms", label: "自习座位", module: "M1" },
  { to: "/m2", label: "整教室预约", module: "M2" },
  { to: "/m3", label: "报修工单", module: "M3" },
] as const;

/**
 * Authenticated frame: header with module navigation, page outlet, version footer. Below
 * 768px the header folds into two rows (brand + session, then a scrollable nav); see global.css.
 */
export function AppShell() {
  const session = useSession();
  const location = useLocation();
  // A deliberate sign-out starts the next login afresh; only a lost session or a signed-out
  // deep link carries `from`, so the login can return the visitor where they were.
  const signedOut = useRef(false);
  const inbox = useQuery({
    queryKey: notificationQueryKey(session?.user.sub ?? "anonymous"),
    queryFn: fetchNotifications,
    enabled: Boolean(session),
  });
  if (!session) {
    const state = signedOut.current ? undefined : { from: location.pathname };
    return <Navigate to="/login" replace state={state} />;
  }
  const unreadLabel = unreadBadgeText(inbox.data?.unreadCount ?? 0);

  return (
    <div className="shell">
      <header className="shell__header">
        <Link to="/" className="shell__brand">
          校园资源服务平台
          <small>自习座位 · 整教室预约 · 物业报修</small>
        </Link>
        <nav className="shell__nav" aria-label="模块导航">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to}>
              <span aria-hidden="true" className="shell__nav-module">
                {item.module} ·{" "}
              </span>
              {item.label}
            </NavLink>
          ))}
          <NavLink to="/notifications">
            <span aria-hidden="true" className="shell__nav-module">
              D ·{" "}
            </span>
            消息中心
            {unreadLabel ? (
              <span
                className="shell__unread"
                role="status"
                aria-label={`${unreadLabel} 条未读消息`}
              >
                {unreadLabel}
              </span>
            ) : null}
          </NavLink>
        </nav>
        <span className="shell__session">
          <span className="shell__user">
            {session.user.displayName}
            <span className="shell__roles">（{session.user.roles.join(", ")}）</span>
          </span>
          <Button
            size="small"
            onClick={() => {
              signedOut.current = true;
              authStore.signOut();
            }}
          >
            退出
          </Button>
        </span>
      </header>
      <main className="shell__main">
        <Outlet />
      </main>
      <footer className="shell__footer">
        <VersionBar />
      </footer>
    </div>
  );
}
