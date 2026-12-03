import { describe, expect, it } from "vitest";
import { selectRestaurantTable, type RestaurantTableCandidate } from "./restaurant-booking";

const candidates: RestaurantTableCandidate[] = [
  { resourceId: "table-small", slotId: "slot-small", tableCapacity: 2, slotCapacity: 1, activeReservations: 0, section: "Indoor", active: true },
  { resourceId: "table-large", slotId: "slot-large", tableCapacity: 6, slotCapacity: 1, activeReservations: 0, section: "Outdoor", active: true },
  { resourceId: "table-full", slotId: "slot-full", tableCapacity: 8, slotCapacity: 1, activeReservations: 1, section: "Indoor", active: true },
];

describe("restaurant table allocation", () => {
  it("selects the first available real table with enough seats", () => {
    expect(selectRestaurantTable(candidates, 4)?.resourceId).toBe("table-large");
  });
  it("honors a requested dining section without falling back to another section", () => {
    expect(selectRestaurantTable(candidates, 4, "Indoor")).toBeUndefined();
  });
  it("does not use a table that already has an overlapping reservation", () => {
    expect(selectRestaurantTable(candidates, 4, "Indoor")).toBeUndefined();
    expect(selectRestaurantTable(candidates, 7)?.resourceId).toBeUndefined();
  });
});
