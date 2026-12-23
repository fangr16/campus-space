import { Navigate, Route, Routes } from "react-router";
import { LoginPage } from "./features/auth/LoginPage";
import { MyReservationsPage } from "./features/m1/MyReservationsPage";
import { RoomSeatsPage } from "./features/m1/RoomSeatsPage";
import { RoomsPage } from "./features/m1/RoomsPage";
import { ApprovalQueuePage } from "./features/m2/ApprovalQueuePage";
import { BookingFormPage } from "./features/m2/BookingFormPage";
import { MyBookingsPage } from "./features/m2/MyBookingsPage";
import { TicketsPage } from "./features/m3/TicketsPage";
import { NotificationsPage } from "./features/notifications/NotificationsPage";
import { AppShell } from "./features/shell/AppShell";

/** Route table. Everything under AppShell requires a session. */
export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/m1/rooms" replace />} />
        <Route path="/m1/rooms" element={<RoomsPage />} />
        <Route path="/m1/rooms/:id" element={<RoomSeatsPage />} />
        <Route path="/m1/reservations" element={<MyReservationsPage />} />
        <Route path="/m2" element={<MyBookingsPage />} />
        <Route path="/m2/new" element={<BookingFormPage />} />
        <Route path="/m2/approvals" element={<ApprovalQueuePage />} />
        <Route path="/m3" element={<TicketsPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
