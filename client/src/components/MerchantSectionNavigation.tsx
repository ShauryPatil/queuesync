import type { LucideIcon } from "lucide-react";
import { useCallback } from "react";
import {
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  LayoutDashboard,
  ListChecks,
  Radio,
  Settings2,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";

export type MerchantSectionId =
  | "overview"
  | "queue"
  | "resources"
  | "services"
  | "bookings"
  | "analytics"
  | "notifications"
  | "history"
  | "settings"
  | "admin";

export const merchantSections: { id: MerchantSectionId; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "queue", label: "Live queue", icon: Radio },
  { id: "resources", label: "Resources & slots", icon: Wrench },
  { id: "services", label: "Services", icon: Building2 },
  { id: "bookings", label: "Bookings", icon: CalendarClock },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "history", label: "Operational history", icon: ListChecks },
  { id: "settings", label: "Business settings", icon: Settings2 },
  { id: "admin", label: "Platform review", icon: SlidersHorizontal },
];

export function merchantSectionHref(section: MerchantSectionId, businessId?: string) {
  if (section === "overview") return "/merchant";
  if (section === "services") {
    const query = businessId ? `?businessId=${encodeURIComponent(businessId)}` : "";
    return `/merchant/services${query}`;
  }
  return `/merchant?view=${section}`;
}

export function useMerchantServicesPrefetch(businessId?: string | null) {
  const utils = trpc.useUtils();
  return useCallback(() => {
    // Warm first-view data on pointer or keyboard intent without changing its API source.
    if (!businessId) return;
    void Promise.all([
      utils.services.list.prefetch({ businessId }),
      utils.resources.list.prefetch({ businessId }),
    ]);
  }, [businessId, utils]);
}

export function MerchantSectionNavigation({
  activeSection,
  onNavigate,
  businessId,
  showAdmin = false,
}: {
  activeSection: MerchantSectionId;
  onNavigate?: (section: MerchantSectionId) => void;
  businessId?: string;
  showAdmin?: boolean;
}) {
  const prefetchServices = useMerchantServicesPrefetch(businessId);
  const sections = merchantSections.filter(section => section.id !== "admin" || showAdmin);
  return (
    <nav aria-label="Merchant workspace navigation" className="space-y-1">
      {sections.map(section => {
        const Icon = section.icon;
        const active = activeSection === section.id;
        const className = `group relative flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card ${active ? "bg-secondary text-foreground shadow-sm" : "text-muted-foreground hover:translate-x-0.5 hover:bg-secondary/60 hover:text-foreground"}`;
        const content = <><Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${active ? "text-primary" : ""}`} /><span>{section.label}</span>{active ? <span aria-hidden="true" className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-primary" /> : null}</>;
        // Services is a separately loaded route. Keep it as a real link so
        // App.tsx can preload its route chunk on hover/focus before navigation.
        return onNavigate && section.id !== "services" ? (
          <button key={section.id} type="button" aria-current={active ? "page" : undefined} className={className} onClick={() => onNavigate(section.id)}>{content}</button>
        ) : (
          <Link key={section.id} href={merchantSectionHref(section.id, businessId)} aria-current={active ? "page" : undefined} className={className} onPointerEnter={section.id === "services" ? prefetchServices : undefined} onPointerDown={section.id === "services" ? prefetchServices : undefined} onFocus={section.id === "services" ? prefetchServices : undefined}>{content}</Link>
        );
      })}
    </nav>
  );
}
