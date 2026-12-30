import { NavLink } from "react-router";
import { useMyPermissions } from "../../lib/useMyPermissions";
import { canDecide, canSubmit } from "./bookings.model";
import "./bookings.css";

export function BookingNavigation() {
  const { permissions } = useMyPermissions();
  return (
    <nav className="booking-nav" aria-label="整教室预约导航">
      {canSubmit(permissions) ? (
        <>
          <NavLink to="/m2" end>
            我的申请
          </NavLink>
          <NavLink to="/m2/new">新建申请</NavLink>
        </>
      ) : null}
      {canDecide(permissions) ? <NavLink to="/m2/approvals">审批工作台</NavLink> : null}
    </nav>
  );
}

export function BookingHeading({ title }: { title: string }) {
  return (
    <>
      <header className="page__head">
        <div>
          <p className="page__eyebrow">M2 · 整教室预约与审批</p>
          <h1 className="page__title">{title}</h1>
        </div>
      </header>
      <BookingNavigation />
    </>
  );
}
