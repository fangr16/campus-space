import { Navigate, Route, Routes } from "react-router";
import { LoginPage } from "./features/auth/LoginPage";
import { WorkbenchPage } from "./features/home/WorkbenchPage";
import { AdminAuditPage } from "./features/m1/admin/AdminAuditPage";
import { AdminIndex } from "./features/m1/admin/AdminFrame";
import { AdminNewRoomPage } from "./features/m1/admin/AdminNewRoomPage";
import { AdminRolesPage } from "./features/m1/admin/AdminRolesPage";
import { AdminRoomPage } from "./features/m1/admin/AdminRoomPage";
import { AdminRoomStatsPage } from "./features/m1/admin/AdminRoomStatsPage";
import { AdminRoomsPage } from "./features/m1/admin/AdminRoomsPage";
import { AdminRulesPage } from "./features/m1/admin/AdminRulesPage";
import { AdminStatsPage } from "./features/m1/admin/AdminStatsPage";
import { AdminUsersPage } from "./features/m1/admin/AdminUsersPage";
import { AdminViolationsPage } from "./features/m1/admin/AdminViolationsPage";
import { CheckInPage } from "./features/m1/CheckInPage";
import { M1Layout } from "./features/m1/M1Layout";
import { MyReservationsPage } from "./features/m1/MyReservationsPage";
import { RoomSeatsPage } from "./features/m1/RoomSeatsPage";
import { RoomsPage } from "./features/m1/RoomsPage";
import { ScreenPage } from "./features/m1/ScreenPage";
import { ApprovalQueuePage } from "./features/m2/ApprovalQueuePage";
import { BookingFormPage } from "./features/m2/BookingFormPage";
import { MyBookingsPage } from "./features/m2/MyBookingsPage";
import { TicketsPage } from "./features/m3/TicketsPage";
import { NotificationsPage } from "./features/notifications/NotificationsPage";
import { AppShell } from "./features/shell/AppShell";
import { PageErrorBoundary } from "./features/shell/PageErrorBoundary";

/**
 * Route table. Everything under AppShell requires a session; the classroom screen does not,
 * it proves itself with the room's screen key (REQ-M1-05).
 */
export function App() {
  return (
    <PageErrorBoundary>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/m1/screen/:roomId" element={<ScreenPage />} />
        <Route element={<AppShell />}>
          <Route index element={<WorkbenchPage />} />
          {/* The scanned check-in page stays bare; every other M1 page has the sidebar (TASK-085). */}
          <Route path="/m1/check-in/:roomId/:code" element={<CheckInPage />} />
          <Route element={<M1Layout />}>
            <Route path="/m1/rooms" element={<RoomsPage />} />
            <Route path="/m1/rooms/:id" element={<RoomSeatsPage />} />
            <Route path="/m1/reservations" element={<MyReservationsPage />} />
            <Route path="/m1/admin" element={<AdminIndex />} />
            <Route path="/m1/admin/rooms" element={<AdminRoomsPage />} />
            <Route path="/m1/admin/rooms/new" element={<AdminNewRoomPage />} />
            <Route path="/m1/admin/rooms/:id" element={<AdminRoomPage />} />
            <Route path="/m1/admin/violations" element={<AdminViolationsPage />} />
            <Route path="/m1/admin/stats" element={<AdminStatsPage />} />
            <Route path="/m1/admin/stats/rooms/:id" element={<AdminRoomStatsPage />} />
            <Route path="/m1/admin/settings" element={<AdminRulesPage />} />
            <Route path="/m1/admin/roles" element={<AdminRolesPage />} />
            <Route path="/m1/admin/users" element={<AdminUsersPage />} />
            <Route path="/m1/admin/audit" element={<AdminAuditPage />} />
          </Route>
          <Route path="/m2" element={<MyBookingsPage />} />
          <Route path="/m2/new" element={<BookingFormPage />} />
          <Route path="/m2/approvals" element={<ApprovalQueuePage />} />
          <Route path="/m3" element={<TicketsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </PageErrorBoundary>
  );
}
