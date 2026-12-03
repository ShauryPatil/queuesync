import { describe, expect, it } from "vitest";
import { BUSINESS_PRESET_IDS, BUSINESS_PRESETS, getBusinessPreset } from "../shared/businessPresets";

describe("business preset catalog", () => {
  it("provides the four supported preset identifiers", () => {
    expect(BUSINESS_PRESET_IDS).toEqual(["RESTAURANT", "CLINIC", "SALON", "CUSTOM"]);
  });

  it("offers suggestions without making them operational records", () => {
    expect(BUSINESS_PRESETS.RESTAURANT.suggestedServices).toContain("Dinner");
    expect(BUSINESS_PRESETS.CLINIC.suggestedResourceTypes).toContain("Consultation room");
    expect(BUSINESS_PRESETS.SALON.suggestedServices).toContain("Haircut");
    expect(BUSINESS_PRESETS.CUSTOM.suggestedServices).toEqual([]);
  });

  it("safely interprets missing or unknown legacy values as custom", () => {
    expect(getBusinessPreset(null).id).toBe("CUSTOM");
    expect(getBusinessPreset("legacy-category").id).toBe("CUSTOM");
  });
});
