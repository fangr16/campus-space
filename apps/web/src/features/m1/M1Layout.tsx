import "./m1-layout.css";
import {
  BankOutlined,
  BarChartOutlined,
  CalendarOutlined,
  ControlOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  TeamOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { ConfigProvider, Drawer } from "antd";
import { type ComponentType, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { useSession } from "../../lib/app-context";
import { useMyPermissions } from "./admin/useMyPermissions";
import { M1_THEME } from "./M1Page";
import { m1NavGroups, type NavGroup, type NavIcon } from "./m1-nav.model";

/** Below this width the sidebar folds into the menu button (m1-layout.css says the same). */
const PHONE_MAX_PX = 900;

/** The picture in front of each page; it is what tells a page from a group heading. */
const ICONS: Readonly<Record<NavIcon, ComponentType>> = {
  search: SearchOutlined,
  calendar: CalendarOutlined,
  room: BankOutlined,
  warning: WarningOutlined,
  chart: BarChartOutlined,
  rules: ControlOutlined,
  roles: SafetyCertificateOutlined,
  users: TeamOutlined,
};

interface SideNavProps {
  groups: NavGroup[];
  label: string;
  /** Keeps heading ids unique while the sidebar and the drawer are both in the page. */
  idPrefix: string;
  /** Called on any link, the page already shown included, so the drawer can close. */
  onNavigate?: () => void;
}

function SideNav({ groups, label, idPrefix, onNavigate }: SideNavProps) {
  return (
    <nav className="m1-side" aria-label={label}>
      {groups.map((group) => (
        <div key={group.key} className="m1-side__group">
          <p className="m1-side__heading" id={`${idPrefix}-${group.key}`}>
            {group.label}
          </p>
          <ul aria-labelledby={`${idPrefix}-${group.key}`}>
            {group.items.map((item) => {
              const Icon = ICONS[item.icon];
              return (
                <li key={item.to}>
                  <NavLink to={item.to} className="m1-side__link" onClick={onNavigate}>
                    <span aria-hidden="true" className="m1-side__icon">
                      <Icon />
                    </span>
                    {item.label}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/**
 * Frame of the M1 pages (REQ-M1-14, TASK-085): a sidebar of the pages this person may use, by
 * their roles and the M1 permissions platform reports now, beside the page. Below 900px the
 * sidebar folds into a menu button that slides it in from the left and closes on the next
 * page. Someone with no page in it (no role) gets neither. The classroom screen and the scanned
 * check-in page stay outside it.
 */
export function M1Layout() {
  const roles = useSession()?.user.roles ?? [];
  const mine = useMyPermissions();
  const groups = m1NavGroups(roles, mine.permissions);
  const hasSide = groups.length > 0;
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  // Choosing a page in the drawer moves to it; the drawer then gets out of the way.
  useEffect(() => {
    if (pathname) setOpen(false);
  }, [pathname]);
  // Widening the window past the phone layout shows the sidebar, so the drawer goes away.
  useEffect(() => {
    const wide = window.matchMedia(`(min-width: ${PHONE_MAX_PX + 1}px)`);
    const close = () => {
      if (wide.matches) setOpen(false);
    };
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);

  return (
    <ConfigProvider theme={M1_THEME}>
      <div className={hasSide ? "m1-layout" : "m1-layout m1-layout--bare"}>
        {hasSide ? (
          <aside className="m1-layout__side">
            <SideNav groups={groups} label="自习座位导航" idPrefix="m1-side" />
          </aside>
        ) : null}
        <div className="m1-layout__main">
          {hasSide ? (
            <button
              type="button"
              className="m1-menu-button"
              aria-expanded={open}
              aria-controls={open ? "m1-drawer" : undefined}
              onClick={() => setOpen(true)}
            >
              <span aria-hidden="true" className="m1-menu-button__icon" />
              菜单
            </button>
          ) : null}
          <Outlet />
        </div>
      </div>
      <Drawer
        id="m1-drawer"
        open={open}
        onClose={() => setOpen(false)}
        placement="left"
        size={288}
        title="菜单"
        rootClassName="m1-drawer"
      >
        <SideNav
          groups={groups}
          label="自习座位导航（菜单）"
          idPrefix="m1-drawer"
          onNavigate={() => setOpen(false)}
        />
      </Drawer>
    </ConfigProvider>
  );
}
