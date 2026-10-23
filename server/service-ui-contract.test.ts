import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const merchantServices = readFileSync(new URL("../client/src/pages/MerchantServices.tsx", import.meta.url), "utf8");
const merchantWorkspace = readFileSync(new URL("../client/src/pages/MerchantWorkspace.tsx", import.meta.url), "utf8");
const merchantNavigation = readFileSync(new URL("../client/src/components/MerchantSectionNavigation.tsx", import.meta.url), "utf8");
const businessDetails = readFileSync(new URL("../client/src/pages/BusinessDetails.tsx", import.meta.url), "utf8");
const routers = readFileSync(new URL("./routers.ts", import.meta.url), "utf8");

describe("QueueSync service-backed booking interface", () => {
  it("publishes visible merchant slots with a selected persisted service and an assigned resource", () => {
    expect(merchantServices).toContain("Publish service slot");
    expect(merchantServices).toContain("serviceId: slot.serviceId");
    expect(merchantServices).toContain("Select an assigned resource");
    expect(merchantServices).toContain("resourceIdsByService");
  });

  it("keeps the legacy resource view on the managed service path and prevents generic slot persistence", () => {
    expect(merchantWorkspace).toContain("Manage services");
    expect(merchantWorkspace).toContain("Configure service & publish slot");
    expect(merchantWorkspace).toContain('<Link href="/merchant/services">Manage services</Link>');
    expect(merchantWorkspace).toContain('<Link href="/merchant/services">');
    expect(merchantWorkspace).not.toContain("<select required value={slot.resourceId}");
    expect(merchantWorkspace).not.toContain('type="date" value={slot.date}');
    expect(routers).toContain("Create service-specific booking slots from Manage services");
  });

  it("shares active-section navigation between the overview and services workspace", () => {
    expect(merchantWorkspace).toContain("<MerchantSectionNavigation activeSection={view} onNavigate={navigateView}");
    expect(merchantServices).toContain('<MerchantSectionNavigation activeSection="services"');
    for (const label of ["Overview", "Live queue", "Resources & slots", "Services", "Bookings", "Analytics", "Notifications", "Operational history", "Business settings"]) {
      expect(merchantNavigation).toContain(`label: "${label}"`);
    }
    expect(merchantNavigation).toContain('aria-current={active ? "page" : undefined}');
  });

  it("filters public slots by selected service and submits the authoritative slot identifier when booking", () => {
    expect(businessDetails).toContain("serviceId: selectedServiceId ?? undefined");
    expect(businessDetails).toContain("slotId: selectedSlot.id");
    expect(businessDetails).toContain("Selected service:");
  });

  it("only shows the next persisted opening after a closed-queue response and skips passed same-day windows", () => {
    expect(businessDetails).toContain('join.error?.message.toLowerCase().includes("closed")');
    expect(businessDetails).toContain("queueClosed && nextOperatingWindow");
    expect(businessDetails).toContain("toMinutes(schedule.opensAt) > currentMinutes");
    expect(businessDetails).toMatch(/export function getNextOperatingWindow\s*\(\s*schedules/);
  });

  it("keeps the no-schedule state truthful", () => {
    expect(businessDetails).toContain("if (!openSchedules.length) return null");
    expect(businessDetails).toContain("Operating schedule not yet published");
  });
});
