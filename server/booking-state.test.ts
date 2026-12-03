import { describe, expect, it } from "vitest";
import { canTransitionBooking } from "./booking-state";

describe("restaurant reservation lifecycle", () => {
  it("allows the configured pending-to-seated flow", () => {
    expect(canTransitionBooking("pending", "confirmed")).toBe(true);
    expect(canTransitionBooking("confirmed", "arrived")).toBe(true);
    expect(canTransitionBooking("arrived", "seated")).toBe(true);
    expect(canTransitionBooking("seated", "completed")).toBe(true);
  });
  it("rejects skipping or reversing lifecycle steps", () => {
    expect(canTransitionBooking("pending", "seated")).toBe(false);
    expect(canTransitionBooking("completed", "confirmed")).toBe(false);
  });
});
