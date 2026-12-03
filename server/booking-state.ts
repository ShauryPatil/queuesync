export type BookingLifecycleStatus = "pending" | "confirmed" | "arrived" | "seated" | "completed" | "cancelled" | "no_show";

const ALLOWED_BOOKING_TRANSITIONS: Record<BookingLifecycleStatus, readonly BookingLifecycleStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["arrived", "cancelled", "no_show"],
  arrived: ["seated", "cancelled", "no_show"],
  seated: ["completed"],
  completed: [],
  cancelled: [],
  no_show: [],
};

export function canTransitionBooking(from: BookingLifecycleStatus, to: BookingLifecycleStatus) {
  return ALLOWED_BOOKING_TRANSITIONS[from].includes(to);
}
