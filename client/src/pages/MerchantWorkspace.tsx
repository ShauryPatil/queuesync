import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  Check,
  ChevronRight,
  CircleDot,
  Clock3,
  Gauge,
  LayoutDashboard,
  ListChecks,
  Loader2,
  Plus,
  Radio,
  Settings2,
  SlidersHorizontal,
  UsersRound,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { startLogin } from "@/const";
import { trpc } from "@/lib/trpc";
import { analyticsRangeBounds } from "@/lib/analyticsDateRange";
import {
  applyOptimisticQueueTransition,
  type QueueTransitionTarget,
} from "@/lib/queueOptimistic";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { useRealtime, type QueueSyncRealtimeEvent, type RealtimeStatus } from "@/hooks/useRealtime";
import {
  MotionItem,
  MotionReveal,
  MotionStagger,
} from "@/components/MotionReveal";
import { DesktopOperationsRibbon } from "@/components/DesktopOperationsRibbon";
import { QueueStageColorSettings } from "@/components/QueueStageColorSettings";
import { QueuePrioritySettings } from "@/components/QueuePrioritySettings";
import { DeleteAccountAction } from "@/components/DeleteAccountAction";
import { resolveQueueStageColors } from "@shared/queueStageColors";
import { BUSINESS_PRESETS, BUSINESS_PRESET_IDS, getBusinessPreset, type BusinessPresetId } from "@shared/businessPresets";
import { Link, useLocation } from "wouter";
import { MerchantSectionNavigation, merchantSectionHref, merchantSections, type MerchantSectionId, useMerchantServicesPrefetch } from "@/components/MerchantSectionNavigation";
import { ThemeControl } from "@/components/ThemeControl";

type View = MerchantSectionId;
const nav = merchantSections;

function MerchantWorkspaceContent() {
  const { user, loading, isAuthenticated, refresh, error: authError } = useAuth();
  const [, setLocation] = useLocation();
  const [view, setView] = useState<View>(() => {
    const requested = new URLSearchParams(window.location.search).get("view");
    return nav.some(item => item.id === requested && item.id !== "services")
      ? (requested as View)
      : "overview";
  });
  const navigateView = useCallback((next: View) => {
    if (next === "services") {
      setLocation("/merchant/services");
      return;
    }
    setView(next);
    const nextUrl = next === "overview" ? "/merchant" : `/merchant?view=${next}`;
    window.history.pushState(null, "", nextUrl);
  }, [setLocation]);
  useEffect(() => {
    const restoreView = () => {
      const requested = new URLSearchParams(window.location.search).get("view");
      setView(nav.some(item => item.id === requested && item.id !== "services") ? requested as View : "overview");
    };
    window.addEventListener("popstate", restoreView);
    return () => window.removeEventListener("popstate", restoreView);
  }, []);
  const businesses = trpc.businesses.mine.useQuery(undefined, {
    enabled: isAuthenticated,
  });
  const [businessId, setBusinessId] = useState<string | null>(null);
  const activeBusinessId =
    businessId ?? businesses.data?.[0]?.business.id ?? null;
  const utils = trpc.useUtils();
  const prefetchServices = useMerchantServicesPrefetch(activeBusinessId);
  const prefetchServicesView = useCallback(() => {
    prefetchServices();
    void import("./MerchantServices").catch(() => undefined);
  }, [prefetchServices]);
  const refreshLive = useCallback((event?: QueueSyncRealtimeEvent) => {
    const changed = event?.payload?.changed;
    if (event?.event === "notification:created") {
      void utils.notifications.list.invalidate();
      return;
    }
    if (changed === "queue") {
      void utils.queue.listLive.invalidate({ businessId: activeBusinessId ?? "" });
      void utils.resources.list.invalidate({ businessId: activeBusinessId ?? "" });
      void utils.analytics.get.invalidate({ businessId: activeBusinessId ?? "" });
      return;
    }
    if (changed === "bookings") {
      void utils.bookings.merchantList.invalidate({ businessId: activeBusinessId ?? "" });
      void utils.queue.listLive.invalidate({ businessId: activeBusinessId ?? "" });
      void utils.analytics.get.invalidate({ businessId: activeBusinessId ?? "" });
      return;
    }
    if (changed === "catalog") {
      void utils.services.list.invalidate({ businessId: activeBusinessId ?? "" });
      void utils.resources.list.invalidate({ businessId: activeBusinessId ?? "" });
      return;
    }
    // Unknown envelopes still trigger a safe refresh of the current business views.
    void utils.queue.listLive.invalidate({ businessId: activeBusinessId ?? "" });
    void utils.bookings.merchantList.invalidate({ businessId: activeBusinessId ?? "" });
    void utils.resources.list.invalidate({ businessId: activeBusinessId ?? "" });
    void utils.analytics.get.invalidate({ businessId: activeBusinessId ?? "" });
    void utils.notifications.list.invalidate();
  }, [activeBusinessId, utils]);
  const realtimeStatus = useRealtime(activeBusinessId ?? undefined, refreshLive, true, user?.id);
  const reducedMotion = useReducedMotion();
  const activeBusiness =
    businesses.data?.find(item => item.business.id === activeBusinessId)
      ?.business ?? businesses.data?.[0]?.business;
  const queueStageColors = useMemo(
    () => resolveQueueStageColors(activeBusiness?.settings),
    [activeBusiness?.settings]
  );
  const queueStageStyle = {
    "--queue-waiting": queueStageColors.waiting,
    "--queue-called": queueStageColors.called,
    "--queue-in-service": queueStageColors.in_service,
  } as CSSProperties;
  if (loading) return <WorkspaceLoading />;
  if (authError && !isAuthenticated) return <WorkspaceFailure detail={authError.message} onRetry={() => void refresh()} />;
  if (!isAuthenticated) return <MerchantGate />;
  if (businesses.isLoading) return <WorkspaceLoading />;
  if (businesses.isError && !businesses.data) return <WorkspaceFailure detail={businesses.error.message} onRetry={() => void businesses.refetch()} />;
  if (!activeBusinessId)
    return (
      <Onboarding
        onComplete={() => {
          businesses.refetch();
          refresh();
        }}
      />
    );
  const active =
    businesses.data?.find(item => item.business.id === activeBusinessId) ??
    businesses.data?.[0];
  const allowedNav = nav.filter(
    item => item.id !== "admin" || user?.role === "admin"
  );
  return (
    <div
      className="queue-stage-color-scope merchant-workspace-layout min-h-screen overflow-x-clip bg-background"
      style={queueStageStyle}
    >
      <div className="flex min-h-screen">
        <aside className="merchant-rail hidden w-[17.5rem] shrink-0 border-r bg-card/70 p-4 lg:sticky lg:top-0 lg:flex lg:h-screen lg:self-start lg:flex-col lg:overflow-y-auto">
          <BrandLockup />
          <div className="mt-8">
            <p className="px-3 text-[10px] font-extrabold uppercase tracking-[.16em] text-muted-foreground">
              Operations console
            </p>
            <div className="mt-3">
              <MerchantSectionNavigation activeSection={view} onNavigate={navigateView} businessId={activeBusinessId} showAdmin={user?.role === "admin"} />
            </div>
          </div>
          <div className="surface-card mt-auto rounded-[1.3rem] p-4">
            <p className="text-[10px] font-extrabold uppercase tracking-[.14em] text-muted-foreground">
              Active business
            </p>
            <p className="mt-2 truncate text-sm font-bold">
              {active?.business.name}
            </p>
            <select
              aria-label="Select active business"
              value={activeBusinessId}
              onChange={event => setBusinessId(event.target.value)}
              className="field-polish mt-3 w-full border bg-background px-3 py-2 text-xs font-bold"
            >
              {businesses.data?.map(item => (
                <option key={item.business.id} value={item.business.id}>
                  {item.business.name}
                </option>
              ))}
            </select>
            <Button asChild variant="ghost" size="sm" className="mt-3 w-full">
              <Link href="/">Customer view</Link>
            </Button>
          </div>
        </aside>
        <main className="merchant-content-shell min-w-0 flex-1">
          <DesktopOperationsRibbon />
          <header className="sticky top-0 z-40 border-b bg-background/78 px-4 py-3 backdrop-blur-xl lg:flex lg:h-[4.5rem] lg:items-center lg:justify-between lg:px-8 lg:py-0">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 lg:hidden">
              <div className="min-w-0">
                <BrandLockup />
              </div>
              <div className="flex items-center gap-2">
                <ThemeControl iconOnly />
                <Button asChild variant="outline" size="sm"><Link href="/">Exit</Link></Button>
              </div>
              <div className="col-span-2">
                <select
                  aria-label="Select merchant section"
                  value={view}
                  onFocus={prefetchServicesView}
                  onPointerDown={prefetchServicesView}
                  onChange={event => {
                    const nextView = event.target.value as View;
                    if (nextView === "services") setLocation(merchantSectionHref(nextView, activeBusinessId));
                    else navigateView(nextView);
                  }}
                  className="field-polish min-h-11 w-full min-w-0 border bg-card px-3 py-2 text-sm font-bold"
                >
                  {allowedNav.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="hidden lg:block">
              <p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-primary">
                Merchant workspace
              </p>
              <p className="mt-0.5 text-sm font-bold">
                {nav.find(item => item.id === view)?.label}
              </p>
            </div>
            <div className="hidden lg:flex lg:items-center lg:gap-3">
              <ConnectionPill status={realtimeStatus} />
              <span className="hidden text-sm font-bold xl:block">
                {user?.name ?? "Merchant"}
              </span>
              <ThemeControl />
              <Button asChild variant="outline" size="sm"><Link href="/">Exit</Link></Button>
            </div>
          </header>
          <div className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
            <AnimatePresence mode="wait">
              <motion.div
                key={view}
                initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : { duration: 0.26, ease: [0.23, 1, 0.32, 1] }
                }
              >
                {view === "overview" && (
                  <Overview
                    businessId={activeBusinessId}
                    timezone={active?.business.timezone ?? "Asia/Kolkata"}
                    preset={active?.business.preset}
                    onNavigate={navigateView}
                    realtimeStatus={realtimeStatus}
                  />
                )}
                {view === "queue" && (
                  <LiveQueue businessId={activeBusinessId} preset={businesses.data?.find(item => item.business.id === activeBusinessId)?.business.preset} />
                )}
                {view === "resources" && (
                  <Resources businessId={activeBusinessId} preset={active?.business.preset} />
                )}
                {view === "bookings" && (
                  <MerchantBookings businessId={activeBusinessId} preset={active?.business.preset} />
                )}
                {view === "analytics" && (
                  <Analytics businessId={activeBusinessId} timezone={active?.business.timezone ?? "Asia/Kolkata"} />
                )}
                {view === "notifications" && <MerchantNotifications businessId={activeBusinessId} />}
                {view === "history" && (
                  <OperationalHistory businessId={activeBusinessId} />
                )}
                {view === "settings" && (
                  <BusinessSettings business={active?.business} />
                )}
                {view === "admin" && <AdminRecords />}
                {user?.role === "admin" && view === "overview" ? (
                  <AdminStrip />
                ) : null}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
    </div>
  );
}

export default function MerchantWorkspace() {
  return (
    <div className="merchant-command-frame">
      <MerchantWorkspaceContent />
    </div>
  );
}

function BrandLockup() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="relative grid h-9 w-9 place-items-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
        <span className="absolute inset-1.5 rounded-lg border border-primary-foreground/25" />
        <Radio className="relative h-4 w-4" />
      </span>
      <span className="display-font text-lg font-bold tracking-[-.035em]">
        Queue<span className="text-primary">Sync</span>
      </span>
    </div>
  );
}
function WorkspaceLoading() {
  return (
    <div className="grid min-h-screen place-items-center mesh-bg">
      <div className="surface-card flex items-center gap-3 rounded-2xl px-5 py-4">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        <span className="text-sm font-bold">Preparing your workspace</span>
      </div>
    </div>
  );
}
function WorkspaceFailure({ detail, onRetry }: { detail: string; onRetry: () => void }) {
  return (
    <div className="grid min-h-screen place-items-center mesh-bg p-5">
      <section role="alert" className="surface-card w-full max-w-lg rounded-[1.7rem] p-7 text-center sm:p-9">
        <span className="signal-orb mx-auto h-12 w-12"><Activity className="h-5 w-5" /></span>
        <h1 className="display-font mt-5 text-2xl font-bold">Workspace unavailable</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">{detail || "QueueSync could not load the merchant workspace. Check your connection and retry."}</p>
        <Button className="mt-6" onClick={onRetry}>Try again</Button>
      </section>
    </div>
  );
}
function MerchantGate() {
  return (
    <div className="grid min-h-screen place-items-center mesh-bg p-5">
      <MotionReveal className="surface-card w-full max-w-lg rounded-[2rem] p-7 text-center sm:p-10">
        <span className="signal-orb mx-auto h-14 w-14">
          <Building2 className="h-6 w-6" />
        </span>
        <p className="mt-7 text-xs font-extrabold uppercase tracking-[.16em] text-primary">
          Merchant workspace
        </p>
        <h1 className="display-font mt-3 text-4xl font-bold tracking-[-.055em]">
          Run every service moment with clarity.
        </h1>
        <p className="mt-4 leading-7 text-muted-foreground">
          Sign in to configure your business, manage live queues, and review
          evidence created by real operations.
        </p>
        <Button className="mt-7 w-full" onClick={startLogin}>
          Sign in to merchant workspace <ChevronRight className="h-4 w-4" />
        </Button>
      </MotionReveal>
    </div>
  );
}
function Onboarding({ onComplete }: { onComplete: () => void }) {
  const [form, setForm] = useState({
    name: "",
    slug: "",
    category: "",
    preset: "CUSTOM" as BusinessPresetId,
    area: "",
    defaultServiceDurationMinutes: 30,
  });
  const create = trpc.businesses.create.useMutation({
    onSuccess: () => {
      toast.success(
        "Business created. Configure resources to start operating."
      );
      onComplete();
    },
    onError: error => toast.error(error.message),
  });
  return (
    <div className="grid min-h-screen place-items-center overflow-x-clip mesh-bg p-4 sm:p-6">
      <form
        className="surface-card w-full max-w-3xl rounded-[2rem] p-6 sm:p-8 lg:p-10"
        onSubmit={event => {
          event.preventDefault();
          create.mutate({ ...form, timezone: "Asia/Kolkata" });
        }}
      >
        <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_14rem]">
          <div>
            <div className="flex items-center gap-3">
              <span className="signal-orb h-11 w-11">
                <Building2 className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-bold text-primary">QueueSync</p>
                <p className="text-xs font-semibold text-muted-foreground">
                  Merchant onboarding
                </p>
              </div>
            </div>
            <h1 className="display-font mt-6 max-w-xl text-[clamp(2.2rem,7vw,3.7rem)] font-bold leading-[.98] tracking-[-.065em]">
              Create your operating space.
            </h1>
            <p className="mt-4 max-w-xl leading-7 text-muted-foreground">
              Start with your real business details. QueueSync never creates
              operational placeholder data.
            </p>
          </div>
          <div className="rounded-[1.3rem] border bg-secondary/60 p-4">
            <p className="text-xs font-extrabold uppercase tracking-[.14em] text-primary">
              Setup flow
            </p>
            <div className="mt-4 space-y-3 text-sm font-semibold">
              <p className="flex gap-2">
                <span className="text-primary">01</span>Business profile
              </p>
              <p className="flex gap-2">
                <span className="text-primary">02</span>Resources & schedule
              </p>
              <p className="flex gap-2">
                <span className="text-primary">03</span>Real bookings & queues
              </p>
            </div>
          </div>
        </div>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <FormField label="Business type">
            <select
              className="field-polish h-11 w-full rounded-xl border border-input bg-background px-3 text-sm"
              value={form.preset}
              onChange={event => {
                const preset = event.target.value as BusinessPresetId;
                const previousDefault = getBusinessPreset(form.preset).defaultCategory;
                const nextDefault = BUSINESS_PRESETS[preset].defaultCategory;
                setForm({
                  ...form,
                  preset,
                  category: preset === "CUSTOM"
                    ? (form.category === previousDefault ? "" : form.category)
                    : nextDefault,
                });
              }}
            >
              {BUSINESS_PRESET_IDS.map(preset => <option key={preset} value={preset}>{BUSINESS_PRESETS[preset].label}</option>)}
            </select>
            <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{BUSINESS_PRESETS[form.preset].summary}</p>
            {form.preset !== "CUSTOM" ? <p className="mt-1 text-xs leading-5 text-muted-foreground">Suggested {BUSINESS_PRESETS[form.preset].serviceLabel.toLowerCase()}: {BUSINESS_PRESETS[form.preset].suggestedServices.join(", ")}. Suggested {BUSINESS_PRESETS[form.preset].resourceLabel.toLowerCase()}: {BUSINESS_PRESETS[form.preset].suggestedResourceTypes.join(", ")}. These are setup ideas only; add your real records after creating the business.</p> : null}
          </FormField>
          <FormField label="Business name">
            <Input
              required
              className="field-polish h-11"
              value={form.name}
              onChange={event =>
                setForm({
                  ...form,
                  name: event.target.value,
                  slug: event.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/(^-|-$)/g, ""),
                })
              }
              placeholder="Your business name"
            />
          </FormField>
          <FormField label="Category">
            <Input
              required
              className="field-polish h-11"
              value={form.category}
              onChange={event =>
                setForm({ ...form, category: event.target.value })
              }
              placeholder="Salon, gaming café, clinic…"
            />
          </FormField>
          <FormField label="Public URL slug">
            <Input
              required
              className="field-polish h-11"
              value={form.slug}
              onChange={event => setForm({ ...form, slug: event.target.value })}
              placeholder="your-business"
            />
          </FormField>
          <FormField label="Area or location">
            <Input
              className="field-polish h-11"
              value={form.area}
              onChange={event => setForm({ ...form, area: event.target.value })}
              placeholder="e.g., Andheri West"
            />
          </FormField>
          <FormField label="Default service duration (minutes)">
            <Input
              className="field-polish h-11"
              type="number"
              min="5"
              max="480"
              value={form.defaultServiceDurationMinutes}
              onChange={event =>
                setForm({
                  ...form,
                  defaultServiceDurationMinutes: Number(event.target.value),
                })
              }
            />
          </FormField>
        </div>
        <div className="mt-7 flex flex-col gap-3 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-5 text-muted-foreground">
            You can add real resources, operating hours, and bookable slots
            after this first step.
          </p>
          <Button className="w-full sm:w-auto" loading={create.isPending}>
            {create.isPending ? "Creating business…" : "Create business"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function WorkspaceTitle({
  eyebrow,
  title,
  detail,
  action,
}: {
  eyebrow: string;
  title: string;
  detail?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <div className="section-kicker">{eyebrow}</div>
        <h1 className="display-font mt-3 text-[clamp(2rem,4vw,3.2rem)] font-bold leading-[1.02] tracking-[-.055em]">
          {title}
        </h1>
        {detail ? (
          <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
            {detail}
          </p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

function Overview({
  businessId,
  timezone,
  preset,
  onNavigate,
  realtimeStatus,
}: {
  businessId: string;
  timezone: string;
  preset?: BusinessPresetId;
  onNavigate: (view: View) => void;
  realtimeStatus: RealtimeStatus;
}) {
  const [range, setRange] = useState<"today" | "week" | "month">("week");
  const bounds = useMemo(() => {
    const to = new Date();
    return analyticsRangeBounds(to, timezone, range === "today" ? 0 : range === "week" ? 6 : 29);
  }, [range, timezone]);
  const analytics = trpc.analytics.get.useQuery({ businessId, ...bounds });
  const presetDefinition = getBusinessPreset(preset);
  const bookingMetricLabel = presetDefinition.id === "RESTAURANT" ? "Reservations" : presetDefinition.id === "CUSTOM" ? "Bookings" : "Appointments";
  const queueMetricLabel = presetDefinition.id === "RESTAURANT" || presetDefinition.id === "SALON" ? "Walk-ins waiting" : presetDefinition.id === "CLINIC" ? "Patients waiting" : "Live queue";
  const metrics = analytics.data
    ? [
        {
          label: bookingMetricLabel,
          value: analytics.data.totalBookings,
          detail: "Within selected period",
          icon: CalendarClock,
          tone: "text-blue-600 dark:text-blue-300",
        },
        {
          label: queueMetricLabel,
          value: analytics.data.currentQueueLength,
          detail: "Active entries now",
          icon: Radio,
          tone: "text-emerald-600 dark:text-emerald-300",
        },
        {
          label: "Avg. wait",
          value:
            analytics.data.averageWaitMinutes === null
              ? "No data"
              : `${analytics.data.averageWaitMinutes}m`,
          detail: "Called queue entries",
          icon: Clock3,
          tone: "text-amber-600 dark:text-amber-300",
        },
        {
          label: "Utilization",
          value:
            analytics.data.resourceUtilizationPercent === null
              ? "No data"
              : `${analytics.data.resourceUtilizationPercent}%`,
          detail: "Recorded service time ÷ resource calendar capacity",
          icon: Gauge,
          tone: "text-primary",
        },
      ]
    : [];
  return (
    <section>
      <WorkspaceTitle
        eyebrow="Operations overview"
        title="A clear picture of your day."
        detail="This workspace keeps live service activity, capacity, and record-derived metrics together."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ConnectionPill status={realtimeStatus} />
            {(["today", "week", "month"] as const).map(option => (
              <Button
                key={option}
                size="sm"
                variant={range === option ? "default" : "outline"}
                onClick={() => setRange(option)}
              >
                {option === "week"
                  ? "Last 7 days"
                  : option === "month"
                    ? "Last 30 days"
                    : "Today"}
              </Button>
            ))}
          </div>
        }
      />
      <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" aria-busy={analytics.isLoading}>
        {analytics.isLoading ? (
          Array.from({ length: 4 }).map((_, index) => (
            <div key={index} role="status" aria-label="Loading overview metric" className="merchant-metric-command min-h-32 animate-pulse rounded-[1.35rem] p-4 sm:min-h-36 sm:p-5">
              <span className="block h-4 w-4 rounded bg-muted-foreground/25" />
              <span className="mt-5 block h-2.5 w-16 rounded bg-muted-foreground/20 sm:mt-7" />
              <span className="mt-2 block h-8 w-14 rounded bg-muted-foreground/25" />
              <span className="mt-2 block h-2.5 w-24 max-w-full rounded bg-muted-foreground/15" />
            </div>
          ))
        ) : analytics.isError && !analytics.data ? (
          <div role="alert" className="surface-card col-span-full flex flex-col gap-3 rounded-[1.35rem] p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-bold">Overview metrics could not load.</p>
              <p className="mt-1 text-sm text-muted-foreground">{analytics.error.message}</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => void analytics.refetch()}>Retry metrics</Button>
          </div>
        ) : metrics.length ? (
          metrics.map(metric => <MetricCard key={metric.label} {...metric} />)
        ) : (
          <div className="surface-card col-span-full rounded-[1.35rem] p-5 text-sm text-muted-foreground">
            Overview metrics are not available yet.
          </div>
        )}
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-[1.25fr_.75fr]">
        <div className="surface-card rounded-[1.55rem] p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-bold">Booking activity</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Only persisted booking records are displayed.
              </p>
            </div>
            <BarChart3 className="h-5 w-5 text-[var(--signal-blue)]" />
          </div>
          <div className="mt-6 h-52 sm:h-64">
            {analytics.isLoading ? (
              <ChartLoading />
            ) : analytics.data?.bookingsByDay.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.data.bookingsByDay}>
                  <CartesianGrid
                    vertical={false}
                    strokeDasharray="4 4"
                    stroke="var(--border)"
                  />
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11 }}
                  />
                  <YAxis
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11 }}
                  />
                  <Tooltip />
                  <Bar
                    dataKey="volume"
                    fill="var(--signal-blue)"
                    radius={[8, 8, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <ChartEmpty
                icon={BarChart3}
                text="No booking data for this period."
              />
            )}
          </div>
        </div>
        <div className="surface-card rounded-[1.55rem] p-5 sm:p-6">
          <span className="signal-orb h-11 w-11">
            <Activity className="h-4 w-4" />
          </span>
          <p className="mt-6 font-bold">Start operating with intent.</p>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Set up real resources and available slots before inviting customers
            to book or join your live queue.
          </p>
          <div className="mt-6 grid gap-2">
            <Button
              className="justify-between"
              onClick={() => onNavigate("resources")}
            >
              Configure resources <ChevronRight className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              className="justify-between"
              onClick={() => onNavigate("queue")}
            >
              Open live queue <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number | string;
  detail: string;
  icon: LucideIcon;
  tone: string;
}) {
  return (
    <article className="merchant-metric-command metric-command-card rounded-[1.35rem] p-5">
      <Icon className={`h-4 w-4 ${tone}`} />
      <p className="mt-7 text-[10px] font-extrabold uppercase tracking-[.14em] text-muted-foreground">
        {label}
      </p>
      <p className="metric-value mt-1 text-4xl font-bold">{value}</p>
      <p className="mt-2 text-xs text-muted-foreground">{detail}</p>
    </article>
  );
}
function ConnectionPill({ status }: { status: RealtimeStatus }) {
  const copy =
    status === "connected"
      ? "Live connected"
      : status === "connecting"
        ? "Connecting"
        : status === "disconnected"
          ? "Reconnecting"
          : "Live idle";
  return (
    <span className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-2 text-xs font-bold text-muted-foreground">
      <i
        className={`status-dot ${status === "connected" ? "status-dot-pulse" : ""}`}
      />
      {copy}
    </span>
  );
}
function ChartEmpty({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="merchant-empty-state empty-illustration grid h-full min-w-0 place-items-center rounded-xl border border-dashed bg-secondary/25 px-3 text-center">
      <div className="w-full max-w-sm">
        <Icon className="mx-auto h-5 w-5 text-primary" />
        <p className="mx-auto mt-3 max-w-[28ch] break-words text-sm font-semibold">{text}</p>
        <p className="mx-auto mt-1 max-w-[36ch] break-words text-xs text-muted-foreground">
          The visual will appear after real operations create records.
        </p>
      </div>
    </div>
  );
}
function ChartLoading() {
  return (
    <div role="status" aria-label="Loading chart" className="merchant-empty-state grid h-full min-w-0 place-items-center rounded-xl border border-dashed bg-secondary/25 px-4">
      <div className="w-full max-w-sm animate-pulse space-y-3" aria-hidden="true">
        <div className="mx-auto h-5 w-5 rounded bg-muted-foreground/25" />
        <div className="mx-auto h-3 w-40 max-w-full rounded bg-muted-foreground/20" />
        <div className="mx-auto h-2.5 w-56 max-w-full rounded bg-muted-foreground/15" />
      </div>
    </div>
  );
}

function LiveQueue({ businessId, preset }: { businessId: string; preset?: BusinessPresetId }) {
  const queue = trpc.queue.listLive.useQuery({ businessId });
  const resources = trpc.resources.list.useQuery({ businessId });
  const services = trpc.services.list.useQuery({ businessId });
  const priorityOptions = trpc.queue.priorityOptions.useQuery({ businessId });
  const utils = trpc.useUtils();
  const [priorityReasons, setPriorityReasons] = useState<Record<string, string>>({});
  const [walkIn, setWalkIn] = useState({ name: "", contact: "", serviceId: "", resourceId: "" });
  const [pendingTransition, setPendingTransition] = useState<{
    queueEntryId: string;
    to: QueueTransitionTarget;
  } | null>(null);
  const reducedMotion = useReducedMotion();
  const transition = trpc.queue.transition.useMutation({
    onMutate: async variables => {
      await utils.queue.listLive.cancel({ businessId });
      const previousLiveQueue = utils.queue.listLive.getData({ businessId });
      const assignedResource = variables.resourceId
        ? resources.data?.find(resource => resource.id === variables.resourceId)
        : undefined;
      utils.queue.listLive.setData({ businessId }, current =>
        applyOptimisticQueueTransition(current, {
          ...variables,
          resource: assignedResource
            ? { id: assignedResource.id, name: assignedResource.name }
            : undefined,
        })
      );
      setPendingTransition({
        queueEntryId: variables.queueEntryId,
        to: variables.to,
      });
      return { previousLiveQueue };
    },
    onSuccess: () => {
      toast.success("Queue updated.");
    },
    onError: (error, _variables, context) => {
      if (context)
        utils.queue.listLive.setData({ businessId }, context.previousLiveQueue);
      toast.error(error.message);
    },
    onSettled: (_data, _error, variables) => {
      setPendingTransition(current =>
        current?.queueEntryId === variables.queueEntryId ? null : current
      );
      void Promise.all([
        utils.queue.listLive.invalidate({ businessId }),
        utils.resources.list.invalidate({ businessId }),
        utils.analytics.get.invalidate(),
      ]);
    },
  });
  const setPriority = trpc.queue.setPriority.useMutation({
    onSuccess: () => { toast.success("Queue priority updated and customers were notified of position changes."); void utils.queue.listLive.invalidate({ businessId }); },
    onError: error => toast.error(error.message),
    onSettled: () => { void utils.queue.listLive.invalidate({ businessId }); },
  });
  const registerWalkIn = trpc.queue.registerProfessionalWalkIn.useMutation({
    onSuccess: () => { toast.success(preset === "SALON" ? "Walk-in added to the salon queue." : "Walk-in added to the clinic queue."); setWalkIn({ name: "", contact: "", serviceId: "", resourceId: "" }); void utils.queue.listLive.invalidate({ businessId }); },
    onError: error => toast.error(error.message),
  });
  const nextAction = (entry: NonNullable<typeof queue.data>[number]) =>
    entry.entry.status === "waiting"
      ? { label: preset === "CLINIC" ? "Call patient" : "Call", to: "called" as const }
      : entry.entry.status === "called"
        ? { label: preset === "CLINIC" ? "Start consultation" : "Start", to: "in_service" as const }
        : entry.entry.status === "in_service"
          ? { label: preset === "CLINIC" ? "Complete consultation" : "Complete", to: "completed" as const }
          : null;
  const pendingLabel =
    pendingTransition?.to === "called"
      ? "Calling customer…"
      : pendingTransition?.to === "in_service"
        ? "Starting service…"
        : pendingTransition?.to === "completed"
          ? "Completing service…"
          : "Marking no-show…";
  const statusStyle = (status: string) =>
    status === "in_service"
      ? "bg-primary text-primary-foreground"
      : status === "called"
        ? "bg-blue-500/10 text-blue-700 dark:text-blue-300"
        : "bg-amber-500/10 text-amber-700 dark:text-amber-300";
  const nextEligibleId = queue.data?.find(
    item => item.entry.status === "waiting" && (!item.entry.resourceId || item.resource?.status === "available")
  )?.entry.id;
  const nextEligiblePosition = nextEligibleId && queue.data
    ? queue.data.findIndex(item => item.entry.id === nextEligibleId) + 1
    : null;
  return (
    <section>
      <WorkspaceTitle
        eyebrow="Live operations"
        title="Keep the next service moving."
        detail="Each action updates this local view immediately, then reconciles against the verified queue record."
        action={<ConnectionPill status="connected" />}
      />
      {preset === "CLINIC" || preset === "SALON" ? (
        <form className="surface-card mt-5 grid gap-3 rounded-2xl p-4 sm:grid-cols-2 lg:grid-cols-4" onSubmit={event => { event.preventDefault(); if (walkIn.serviceId) registerWalkIn.mutate({ businessId, name: walkIn.name, contact: walkIn.contact || undefined, serviceId: walkIn.serviceId, resourceId: walkIn.resourceId || undefined }); }}>
          <Input required aria-label={preset === "SALON" ? "Walk-in customer name" : "Walk-in patient name"} placeholder={preset === "SALON" ? "Customer name" : "Patient name"} value={walkIn.name} onChange={event => setWalkIn({ ...walkIn, name: event.target.value })} />
          <Input aria-label="Walk-in contact" placeholder="Contact (optional)" value={walkIn.contact} onChange={event => setWalkIn({ ...walkIn, contact: event.target.value })} />
          <select required aria-label={preset === "SALON" ? "Walk-in salon service" : "Walk-in appointment service"} className="field-polish min-h-10 border bg-background px-3 text-sm" value={walkIn.serviceId} onChange={event => setWalkIn({ ...walkIn, serviceId: event.target.value, resourceId: "" })}>
            <option value="">Select service</option>{services.data?.services.filter(service => service.status === "active").map(service => <option key={service.id} value={service.id}>{service.name}</option>)}
          </select>
          <select aria-label={preset === "SALON" ? "Preferred stylist (optional)" : "Assign professional (optional)"} className="field-polish min-h-10 border bg-background px-3 text-sm" value={walkIn.resourceId} onChange={event => setWalkIn({ ...walkIn, resourceId: event.target.value })}>
            <option value="">Any professional</option>{resources.data?.filter(resource => resource.specialty && resource.status === "available" && (!walkIn.serviceId || services.data?.assignments.some(assignment => assignment.service.id === walkIn.serviceId && assignment.resource.id === resource.id))).map(resource => <option key={resource.id} value={resource.id}>{resource.name} · {resource.specialty}</option>)}
          </select>
          {preset === "CLINIC" ? <p className="text-xs leading-5 text-muted-foreground sm:col-span-2 lg:col-span-3">Queue order is administrative and is not a medical triage or priority assessment.</p> : null}
          <Button type="submit" loading={registerWalkIn.isPending} disabled={!walkIn.serviceId}>Register walk-in</Button>
        </form>
      ) : null}
      <AnimatePresence initial={false}>
        {pendingTransition ? (
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            role="status"
            className="mt-6 rounded-[1.2rem] border border-primary/25 bg-primary/7 p-4"
          >
            <div className="flex items-center gap-3">
              <span className="signal-orb h-10 w-10">
                <CircleDot className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-bold">
                  {pendingLabel.replace("…", "")}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  The queue view has moved ahead while QueueSync confirms the
                  update.
                </p>
              </div>
              <Loader2 className="ml-auto h-4 w-4 animate-spin text-primary" />
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
      {preset !== "CLINIC" ? <div className="mt-6"><QueuePrioritySettings businessId={businessId} /></div> : null}
      <div className="mt-7 grid gap-4">
        {queue.isLoading ? (
          Array.from({ length: 2 }).map((_, index) => (
            <div
              key={index}
              className="h-28 animate-pulse rounded-[1.35rem] bg-muted"
            />
          ))
        ) : queue.data?.length ? (
          <AnimatePresence initial={false} mode="popLayout">
            {queue.data.map((item, index) => {
              const action = nextAction(item);
              const defaultResourceId =
                item.entry.resourceId ??
                resources.data?.find(
                  resource => resource.status === "available" && (!(preset === "CLINIC" || preset === "SALON") || Boolean(resource.specialty)) && (!item.entry.serviceId || services.data?.assignments.some(assignment => assignment.service.id === item.entry.serviceId && assignment.resource.id === resource.id))
                )?.id;
              const isEntryPending =
                pendingTransition?.queueEntryId === item.entry.id;
                  const isNextEligible = item.entry.id === nextEligibleId;
              return (
                <motion.article
                  layout="position"
                  key={item.entry.id}
                  initial={
                    reducedMotion ? false : { opacity: 0, y: 14, scale: 0.99 }
                  }
                  animate={{
                    opacity: isEntryPending ? 0.78 : 1,
                    y: 0,
                    scale: 1,
                  }}
                  exit={
                    reducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, x: 24, scale: 0.97 }
                  }
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 390, damping: 30 }
                  }
                  className={`merchant-live-queue-row surface-card relative overflow-hidden rounded-[1.4rem] p-5 ${isEntryPending ? "border-primary/40" : ""}`}
                >
                  <span className="absolute inset-y-0 left-0 w-1 bg-primary" />
                  <div className="flex flex-col gap-4 pl-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-4">
                      <span
                        className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${statusStyle(item.entry.status)}`}
                      >
                        <UsersRound className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-bold">
                            {item.customer?.name || item.entry.walkInName || "Customer"}
                          </p>
                          <span
                            className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[.1em] ${statusStyle(item.entry.status)}`}
                          >
                            {preset === "CLINIC" && item.entry.status === "in_service" ? "in consultation" : preset === "SALON" && item.entry.status === "in_service" ? "in service" : item.entry.status.replace("_", " ")}
                          </span>
                          <span className="text-xs font-bold text-muted-foreground">
                            #{index + 1}
                          </span>
                          <span className="rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[.08em] text-primary">
                            {preset === "CLINIC" ? "Administrative order" : item.entry.priorityLabel}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm text-muted-foreground">
                          Joined{" "}
                          {new Date(item.entry.joinedAt).toLocaleTimeString(
                            [],
                            { hour: "2-digit", minute: "2-digit" }
                          )}
                          {item.resource
                            ? ` · ${item.resource.name}`
                            : " · Resource assignment pending"}
                          {item.entry.walkInContact ? ` · ${item.entry.walkInContact}` : ""}
                        </p>
                        {item.service?.intakeFields?.length ? <dl className="mt-3 grid gap-1.5 text-xs sm:grid-cols-2">{item.service.intakeFields.filter(field => item.entry.intakeResponses?.[field.id] !== undefined && item.entry.intakeResponses?.[field.id] !== "").map(field => <div key={field.id} className="rounded-lg border bg-background/55 px-2.5 py-2"><dt className="font-bold text-muted-foreground">{field.label}</dt><dd className="mt-0.5 break-words text-foreground">{String(item.entry.intakeResponses[field.id])}</dd></div>)}</dl> : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {preset !== "CLINIC" && ["waiting", "called"].includes(item.entry.status) ? <div className="flex flex-col gap-1.5"><select aria-label={`Priority for ${item.customer?.name || item.entry.walkInName || "customer"}`} className="field-polish min-h-9 rounded-md border bg-background px-2.5 text-xs font-bold" value={priorityOptions.data?.find(option => option.label === item.entry.priorityLabel)?.id ?? ""} disabled={setPriority.isPending} onChange={event => { const priorityId = event.target.value; if (priorityId) setPriority.mutate({ queueEntryId: item.entry.id, priorityId, reason: priorityReasons[item.entry.id] }); }}><option value="" disabled>{item.entry.priorityLabel}</option>{priorityOptions.data?.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select><Input aria-label={`Priority reason for ${item.customer?.name || item.entry.walkInName || "customer"}`} className="h-8 w-36 text-xs" maxLength={300} placeholder="Reason (optional)" value={priorityReasons[item.entry.id] ?? ""} onChange={event => setPriorityReasons(current => ({ ...current, [item.entry.id]: event.target.value }))} /></div> : null}
                      {action ? (
                        <Button
                          size="sm"
                          loading={isEntryPending}
                          disabled={
                            Boolean(pendingTransition) ||
                            (action.to === "in_service" && !defaultResourceId) ||
                            (action.to === "called" && !isNextEligible)
                          }
                          onClick={() =>
                            transition.mutate({
                              queueEntryId: item.entry.id,
                              to: action.to,
                              resourceId:
                                action.to === "in_service"
                                  ? defaultResourceId
                                  : undefined,
                            })
                          }
                        >
                          {isEntryPending ? pendingLabel : action.label}
                        </Button>
                      ) : null}
                      {action?.to === "called" && !isNextEligible ? <p className="self-center text-xs text-muted-foreground">{nextEligiblePosition ? `Next in priority order: #${nextEligiblePosition}` : "Waiting for an eligible resource"}</p> : null}
                      {["waiting", "called"].includes(item.entry.status) ? (
                        <Button
                          size="sm"
                          variant="outline"
                          loading={isEntryPending}
                          disabled={Boolean(pendingTransition)}
                          onClick={() =>
                            transition.mutate({
                              queueEntryId: item.entry.id,
                              to: "no_show",
                            })
                          }
                        >
                          {isEntryPending ? pendingLabel : "No-show"}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </AnimatePresence>
        ) : (
          <div className="empty-illustration surface-card rounded-[1.55rem] p-10 text-center">
            <span className="signal-orb mx-auto h-14 w-14">
              <Radio className="h-5 w-5" />
            </span>
            <p className="mt-5 text-lg font-bold">
              No customers are currently in the live queue.
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
              New entries will animate here from the real customer flow as soon
              as they join.
            </p>
            <Button asChild variant="outline" className="mt-6"><Link href="/">Open customer view</Link></Button>
          </div>
        )}
      </div>
    </section>
  );
}

function Resources({ businessId, preset }: { businessId: string; preset?: BusinessPresetId }) {
  const resources = trpc.resources.list.useQuery({ businessId });
  const schedules = trpc.schedules.list.useQuery({ businessId });
  const [resource, setResource] = useState({
    name: "",
    resourceType: "",
    specialty: "",
    description: "",
    diningSection: "",
    capacity: 1,
    configuredServiceDurationMinutes: 30,
  });
  const [schedule, setSchedule] = useState({
    dayOfWeek: 1,
    opensAt: "09:00",
    closesAt: "18:00",
    resourceId: "",
  });
  const [editingResourceId, setEditingResourceId] = useState<string | null>(null);
  const [resourceEdit, setResourceEdit] = useState({ name: "", resourceType: "", specialty: "", description: "", diningSection: "", capacity: 1 });
  const presetDefinition = getBusinessPreset(preset);
  const utils = trpc.useUtils();
  const createResource = trpc.resources.create.useMutation({
    onSuccess: () => {
      toast.success("Resource added.");
      setResource({
        name: "",
        resourceType: "",
        specialty: "",
        description: "",
        diningSection: "",
        capacity: 1,
        configuredServiceDurationMinutes: 30,
      });
      utils.resources.list.invalidate({ businessId });
    },
    onError: error => toast.error(error.message),
  });
  const updateResource = trpc.resources.update.useMutation({
    onSuccess: () => {
      utils.resources.list.invalidate({ businessId });
      toast.success("Resource status updated.");
    },
    onError: error => toast.error(error.message),
  });
  const createSchedule = trpc.schedules.create.useMutation({
    onSuccess: () => {
      utils.schedules.list.invalidate({ businessId });
      toast.success("Operating schedule saved.");
    },
    onError: error => toast.error(error.message),
  });
  return (
    <section>
      <WorkspaceTitle
        eyebrow="Capacity configuration"
        title={`${presetDefinition.resourceLabel}, availability, and slots.`}
        detail="Define actual capacity before customers discover a bookable time or a live queue."
        action={
          <Button
            variant="outline"
            asChild
          >
            <Link href={merchantSectionHref("services", businessId)}>Manage services</Link>
          </Button>
        }
      />
      <div className="mt-8 grid gap-5 xl:grid-cols-[1.1fr_.9fr]">
        <div className="surface-card rounded-[1.55rem] p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <p className="font-bold">{presetDefinition.resourceLabel}</p>
            <Badge variant="secondary">
              {resources.data?.length ?? 0} configured
            </Badge>
          </div>
          <div className="mt-5 space-y-3">
            {resources.data?.length ? (
              resources.data.map(item => (
                <div
                  key={item.id}
                  className="rounded-xl border bg-background/60 p-4"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-bold">{item.name}</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {item.resourceType}{item.specialty ? ` · ${item.specialty}` : ""}{item.diningSection ? ` · ${item.diningSection}` : ""} · capacity {item.capacity} ·{" "}
                        {item.configuredServiceDurationMinutes} min
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                    {editingResourceId === item.id ? <Button size="sm" loading={updateResource.isPending} onClick={() => updateResource.mutate({ businessId, resourceId: item.id, changes: { ...resourceEdit, specialty: resourceEdit.specialty || null, diningSection: resourceEdit.diningSection || null } }, { onSuccess: () => setEditingResourceId(null) })}>Save details</Button> : <Button size="sm" variant="outline" onClick={() => { setEditingResourceId(item.id); setResourceEdit({ name: item.name, resourceType: item.resourceType, specialty: item.specialty ?? "", description: item.description ?? "", diningSection: item.diningSection ?? "", capacity: item.capacity }); }}>Edit details</Button>}
                    <select
                      value={item.status}
                      onChange={event =>
                        updateResource.mutate({
                          businessId,
                          resourceId: item.id,
                          changes: {
                            status: event.target.value as
                              "available" | "busy" | "offline" | "maintenance",
                          },
                        })
                      }
                      className="field-polish border bg-card px-3 py-2 text-sm font-bold capitalize"
                    >
                      <option value="available">Available</option>
                      <option value="busy">Busy</option>
                      <option value="offline">Offline</option>
                      <option value="maintenance">Maintenance</option>
                    </select>
                    </div>
                  </div>
                  {editingResourceId === item.id ? <div className="mt-3 grid gap-2 sm:grid-cols-2"><Input aria-label="Resource name" value={resourceEdit.name} onChange={event => setResourceEdit({ ...resourceEdit, name: event.target.value })} /><Input aria-label="Resource type" value={resourceEdit.resourceType} onChange={event => setResourceEdit({ ...resourceEdit, resourceType: event.target.value })} />{preset === "CLINIC" || preset === "SALON" ? <><Input aria-label={preset === "SALON" ? "Staff role or specialty" : "Professional specialty"} value={resourceEdit.specialty} onChange={event => setResourceEdit({ ...resourceEdit, specialty: event.target.value })} placeholder={preset === "SALON" ? "Role or specialty (blank for a room or equipment)" : "Specialty (leave blank for a room or equipment)"} /><Input aria-label="Professional description" value={resourceEdit.description} onChange={event => setResourceEdit({ ...resourceEdit, description: event.target.value })} placeholder="Professional description" /></> : null}{preset === "RESTAURANT" ? <Input aria-label="Dining section" value={resourceEdit.diningSection} onChange={event => setResourceEdit({ ...resourceEdit, diningSection: event.target.value })} placeholder="Dining section" /> : null}<Input aria-label="Resource capacity" type="number" min="1" max="100" value={resourceEdit.capacity} onChange={event => setResourceEdit({ ...resourceEdit, capacity: Number(event.target.value) })} /></div> : null}
                </div>
              ))
            ) : (
              <div className="empty-illustration rounded-xl border border-dashed bg-secondary/25 p-6 text-sm leading-6 text-muted-foreground">
                Add your first real resource to start accepting customer
                activity.
              </div>
            )}
          </div>
          <form
            className="mt-5 grid gap-3 rounded-[1.2rem] border bg-secondary/40 p-4 sm:grid-cols-2"
            onSubmit={event => {
              event.preventDefault();
              createResource.mutate({
                businessId,
                resource: { ...resource, specialty: resource.specialty || undefined, diningSection: resource.diningSection || undefined, isPublic: "yes" },
              });
            }}
          >
            {presetDefinition.suggestedResourceTypes.length ? <div className="flex flex-wrap gap-2 sm:col-span-full" aria-label="Suggested resource types">{presetDefinition.suggestedResourceTypes.map(type => <button key={type} type="button" onClick={() => setResource(current => ({ ...current, resourceType: type }))} className="rounded-full border bg-secondary/50 px-3 py-1.5 text-xs font-semibold hover:border-primary/45 hover:bg-primary/5">{type}</button>)}</div> : null}
            <Input
              required
              className="field-polish h-10"
              placeholder="Resource name"
              value={resource.name}
              onChange={event =>
                setResource({ ...resource, name: event.target.value })
              }
            />
            {preset === "RESTAURANT" ? <Input className="field-polish h-10" placeholder="Dining section (optional)" value={resource.diningSection} onChange={event => setResource({ ...resource, diningSection: event.target.value })} /> : null}
            {preset === "CLINIC" || preset === "SALON" ? <Input className="field-polish h-10" placeholder={preset === "SALON" ? "Staff role or specialty (blank for a room or equipment)" : "Professional specialty (leave blank for a room or equipment)"} value={resource.specialty} onChange={event => setResource({ ...resource, specialty: event.target.value })} /> : null}
            {preset === "CLINIC" || preset === "SALON" ? <Input className="field-polish h-10" placeholder="Professional description (optional)" value={resource.description} onChange={event => setResource({ ...resource, description: event.target.value })} /> : null}
            <Input className="field-polish h-10" aria-label={preset === "RESTAURANT" ? "Table seating capacity" : "Resource capacity"} placeholder="Capacity" type="number" min="1" max="100" value={resource.capacity} onChange={event => setResource({ ...resource, capacity: Number(event.target.value) })} />
            <Input
              required
              className="field-polish h-10"
              placeholder="Type"
              value={resource.resourceType}
              onChange={event =>
                setResource({ ...resource, resourceType: event.target.value })
              }
            />
            <Input
              className="field-polish h-10"
              type="number"
              min="5"
              value={resource.configuredServiceDurationMinutes}
              onChange={event =>
                setResource({
                  ...resource,
                  configuredServiceDurationMinutes: Number(event.target.value),
                })
              }
            />
            <Button
              type="submit"
              size="icon"
              loading={createResource.isPending}
              aria-label="Add resource"
            >
              <Plus className="h-4 w-4" />
            </Button>
          </form>
        </div>
        <div className="space-y-5">
          <div className="surface-card rounded-[1.55rem] p-5">
            <p className="font-bold">Operating schedule</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Saved schedules: {schedules.data?.length ?? 0}
            </p>
            <form
              className="mt-5 grid grid-cols-3 gap-2"
              onSubmit={event => {
                event.preventDefault();
                createSchedule.mutate({
                  businessId,
                  ...schedule,
                  resourceId: schedule.resourceId || undefined,
                  isOpen: "yes",
                });
              }}
            >
              {preset === "CLINIC" || preset === "SALON" ? <label className="col-span-3 grid gap-1.5 text-xs font-semibold text-muted-foreground">{preset === "SALON" ? "Schedule applies to" : "Schedule applies to"}<select className="field-polish min-h-10 border bg-background px-3 text-sm text-foreground" value={schedule.resourceId} onChange={event => setSchedule({ ...schedule, resourceId: event.target.value })}><option value="">{preset === "SALON" ? "Salon opening hours" : "Clinic opening hours"}</option>{resources.data?.filter(item => Boolean(item.specialty)).map(item => <option key={item.id} value={item.id}>{item.name} · {item.specialty}</option>)}</select><span>Use separate schedule rows for breaks or unavailable periods.</span></label> : null}
              <select
                value={schedule.dayOfWeek}
                onChange={event =>
                  setSchedule({
                    ...schedule,
                    dayOfWeek: Number(event.target.value),
                  })
                }
                className="field-polish border bg-background px-2 text-sm font-bold"
              >
                <option value="0">Sun</option>
                <option value="1">Mon</option>
                <option value="2">Tue</option>
                <option value="3">Wed</option>
                <option value="4">Thu</option>
                <option value="5">Fri</option>
                <option value="6">Sat</option>
              </select>
              <Input
                className="field-polish"
                type="time"
                value={schedule.opensAt}
                onChange={event =>
                  setSchedule({ ...schedule, opensAt: event.target.value })
                }
              />
              <Input
                className="field-polish"
                type="time"
                value={schedule.closesAt}
                onChange={event =>
                  setSchedule({ ...schedule, closesAt: event.target.value })
                }
              />
              <Button
                className="col-span-3 mt-1"
                variant="outline"
                loading={createSchedule.isPending}
              >
                {createSchedule.isPending
                  ? "Saving schedule…"
                  : "Save operating hours"}
              </Button>
            </form>
          </div>
          <div className="surface-card rounded-[1.55rem] p-5">
            <p className="font-bold">Service-specific slot publishing</p>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Choose a real service, assign it to a resource, and publish its
              bookable capacity from the dedicated service workflow.
            </p>
            <Button
              className="mt-5 w-full"
              asChild
            >
              <Link href={merchantSectionHref("services", businessId)}>
              Configure service & publish slot
              <ChevronRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

function MerchantBookings({ businessId, preset }: { businessId: string; preset?: BusinessPresetId }) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [sectionFilter, setSectionFilter] = useState("all");
  const [doctorFilter, setDoctorFilter] = useState("all");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState(() => new Date().toLocaleDateString("en-CA"));
  const from = useMemo(() => {
    if (preset === "CLINIC" || preset === "SALON") return new Date(`${dateFilter}T00:00:00`);
    const date = new Date();
    date.setDate(date.getDate() - 30);
    return date;
  }, [dateFilter, preset]);
  const to = useMemo(() => {
    if (preset === "CLINIC" || preset === "SALON") return new Date(from.getTime() + 86_400_000);
    const date = new Date();
    date.setDate(date.getDate() + 30);
    return date;
  }, [from, preset]);
  const bookings = trpc.bookings.merchantList.useQuery({
    businessId,
    from,
    to,
  });
  const utils = trpc.useUtils();
  const transitionBooking = trpc.bookings.transition.useMutation({
    onSuccess: () => { toast.success("Reservation status updated."); void utils.bookings.merchantList.invalidate({ businessId }); },
    onError: error => toast.error(error.message),
  });
  const checkIn = trpc.bookings.checkIn.useMutation({
    onSuccess: () => { toast.success(preset === "SALON" ? "Customer checked in and added to the salon queue." : "Patient checked in and added to the waiting queue."); void Promise.all([utils.bookings.merchantList.invalidate({ businessId }), utils.queue.listLive.invalidate({ businessId })]); },
    onError: error => toast.error(error.message),
  });
  const clinicEndStatus = trpc.bookings.clinicEndStatus.useMutation({
    onSuccess: () => { toast.success(preset === "SALON" ? "Salon appointment status updated." : "Appointment status updated."); void utils.bookings.merchantList.invalidate({ businessId }); },
    onError: error => toast.error(error.message),
  });
  const sections = [...new Set((bookings.data ?? []).map(item => item.resource.diningSection).filter((section): section is string => Boolean(section)))].sort();
  const doctors = [...new Map((bookings.data ?? []).map(item => [item.resource.id, item.resource])).values()];
  const clinicServices = [...new Map((bookings.data ?? []).filter(item => item.service).map(item => [item.service!.id, item.service!])).values()];
  const visibleBookings = (bookings.data ?? []).filter(item => (statusFilter === "all" || item.booking.status === statusFilter) && (preset === "RESTAURANT" ? sectionFilter === "all" || item.resource.diningSection === sectionFilter : true) && (doctorFilter === "all" || item.resource.id === doctorFilter) && (serviceFilter === "all" || item.booking.serviceId === serviceFilter));
  const nextActions: Record<string, Array<{ status: "confirmed" | "arrived" | "seated" | "completed" | "cancelled" | "no_show"; label: string }>> = {
    pending: [{ status: "confirmed", label: "Confirm" }, { status: "cancelled", label: "Decline" }],
    confirmed: [{ status: "arrived", label: "Mark arrived" }, { status: "no_show", label: "No-show" }, { status: "cancelled", label: "Cancel" }],
    arrived: [{ status: "seated", label: "Seat guests" }, { status: "no_show", label: "No-show" }, { status: "cancelled", label: "Cancel" }],
    seated: [{ status: "completed", label: "Complete" }],
  };
  return (
    <section>
      <WorkspaceTitle
        eyebrow="Booking operations"
        title={preset === "RESTAURANT" ? "Reservations and table service." : preset === "SALON" ? "Salon appointments and walk-ins." : "Appointments, with the right context."}
        detail={preset === "RESTAURANT" ? "Manage actual reservation requests, guest arrivals, table occupancy, and walk-ins separately." : preset === "SALON" ? "Manage real customer appointments, staff assignments, check-ins, and walk-ins." : "Upcoming and recent appointments from the active business record."}
      />
      {preset === "RESTAURANT" || preset === "CLINIC" || preset === "SALON" ? <div className="mt-5 flex flex-wrap gap-2">{preset === "CLINIC" || preset === "SALON" ? <Input aria-label="Filter appointments by date" className="w-auto" type="date" value={dateFilter} onChange={event => setDateFilter(event.target.value)} /> : null}<select aria-label="Filter appointments by status" className="field-polish min-h-10 border px-3" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">All statuses</option>{(preset === "CLINIC" || preset === "SALON" ? ["confirmed", "arrived", "seated", "completed", "cancelled", "no_show"] : ["pending", "confirmed", "arrived", "seated", "completed", "cancelled", "no_show"]).map(status => <option key={status} value={status}>{status.replace("_", " ")}</option>)}</select>{preset === "RESTAURANT" ? <select aria-label="Filter reservations by dining section" className="field-polish min-h-10 border px-3" value={sectionFilter} onChange={event => setSectionFilter(event.target.value)}><option value="all">All dining areas</option>{sections.map(section => <option key={section} value={section}>{section}</option>)}</select> : null}{preset === "CLINIC" || preset === "SALON" ? <><select aria-label={preset === "SALON" ? "Filter appointments by staff" : "Filter appointments by doctor"} className="field-polish min-h-10 border px-3" value={doctorFilter} onChange={event => setDoctorFilter(event.target.value)}><option value="all">All professionals</option>{doctors.map(person => <option key={person.id} value={person.id}>{person.name}{person.specialty ? ` · ${person.specialty}` : ""}</option>)}</select><select aria-label="Filter appointments by service" className="field-polish min-h-10 border px-3" value={serviceFilter} onChange={event => setServiceFilter(event.target.value)}><option value="all">All services</option>{clinicServices.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select></> : null}</div> : null}
      <div className="surface-card mt-8 overflow-hidden rounded-[1.55rem]">
        {visibleBookings.length ? (
          <div className="divide-y">
            {visibleBookings.map(item => (
              <div
                key={item.booking.id}
                className="flex flex-col gap-3 p-5 transition-colors hover:bg-secondary/35 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex gap-3">
                  <span className="signal-orb h-10 w-10 shrink-0">
                    <CalendarClock className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="font-bold">
                      {item.customer.name || "Customer"}{" "}
                      <span className="font-medium text-muted-foreground">
                        · {item.resource.name}{(preset === "CLINIC" || preset === "SALON") && item.resource.specialty ? ` · ${item.resource.specialty}` : ""}
                      </span>
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {new Date(item.booking.startsAt).toLocaleString([], {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </p>
                    {preset === "RESTAURANT" ? <p className="mt-1 text-xs text-muted-foreground">{item.booking.partySize} guests · {item.resource.diningSection || "Dining area"} · {item.resource.occupied === "yes" ? "Occupied" : "Not occupied"}</p> : null}
                    {preset === "CLINIC" || preset === "SALON" ? <p className="mt-1 text-xs text-muted-foreground">{item.service?.name || "Appointment"}{item.booking.roomResourceId ? preset === "SALON" ? " · Required resource assigned" : " · Consultation room assigned" : ""}</p> : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2"><Badge variant="secondary" className="h-fit w-fit capitalize">{preset === "CLINIC" && item.booking.status === "seated" ? "in consultation" : preset === "SALON" && item.booking.status === "seated" ? "in service" : item.booking.status.replace("_", " ")}</Badge>{preset === "RESTAURANT" ? nextActions[item.booking.status]?.map(action => <Button key={action.status} size="sm" variant={action.status === "cancelled" || action.status === "no_show" ? "outline" : "default"} loading={transitionBooking.isPending} onClick={() => transitionBooking.mutate({ businessId, bookingId: item.booking.id, to: action.status })}>{action.label}</Button>) : null}{(preset === "CLINIC" || preset === "SALON") && item.booking.status === "confirmed" ? <><Button size="sm" loading={checkIn.isPending} onClick={() => checkIn.mutate({ businessId, bookingId: item.booking.id })}>Check in</Button><Button size="sm" variant="outline" loading={clinicEndStatus.isPending} onClick={() => clinicEndStatus.mutate({ businessId, bookingId: item.booking.id, to: "no_show" })}>No-show</Button><Button size="sm" variant="outline" loading={clinicEndStatus.isPending} onClick={() => clinicEndStatus.mutate({ businessId, bookingId: item.booking.id, to: "cancelled" })}>Cancel</Button></> : null}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-illustration p-10 text-center">
            <span className="signal-orb mx-auto h-14 w-14">
              <CalendarClock className="h-5 w-5" />
            </span>
            <p className="mt-5 font-bold">
              {bookings.isLoading ? "Loading appointments…" : "No appointments match this view."}
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
              Published slots will appear here when real customers reserve them.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

function Analytics({ businessId, timezone }: { businessId: string; timezone: string }) {
  const [range, setRange] = useState("week");
  const bounds = useMemo(() => {
    const to = new Date();
    return analyticsRangeBounds(to, timezone, range === "month" ? 29 : 6);
  }, [range, timezone]);
  const data = trpc.analytics.get.useQuery({ businessId, ...bounds });
  return (
    <section>
      <WorkspaceTitle
        eyebrow="Record-derived analytics"
        title="Evidence for better operations."
        detail="Every metric is calculated from persisted customer, service, and queue records."
        action={
          <select
            value={range}
            onChange={event => setRange(event.target.value)}
            className="field-polish border bg-card px-3 py-2 text-sm font-bold"
          >
            <option value="week">Last 7 days</option>
            <option value="month">Last 30 days</option>
          </select>
        }
      />
      {data.isLoading ? (
        <div className="mt-8 h-72 animate-pulse rounded-[1.55rem] bg-muted" />
      ) : (
        <div className="mt-8 space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <MetricPanel
              title="Booking & service performance"
              accent="text-[var(--signal-blue)]"
              items={[
                {
                  label: "Confirmed bookings",
                  value: data.data?.confirmedBookings ?? 0,
                },
                {
                  label: "Completed services",
                  value: data.data?.completedServices ?? 0,
                },
                {
                  label: "Average service duration",
                  value:
                    data.data?.averageServiceDurationMinutes === null
                      ? "No data"
                      : `${data.data?.averageServiceDurationMinutes}m`,
                },
                { label: "No-shows", value: data.data?.noShows ?? 0 },
              ]}
            />
            <MetricPanel
              title="Queue performance"
              accent="text-primary"
              items={[
                {
                  label: "Average waiting time",
                  value:
                    data.data?.averageWaitMinutes === null
                      ? "No data"
                      : `${data.data?.averageWaitMinutes}m`,
                },
                {
                  label: "Resource utilization",
                  value:
                    data.data?.resourceUtilizationPercent === null
                      ? "No data"
                      : `${data.data?.resourceUtilizationPercent}%`,
                },
                {
                  label: "Queue volume",
                  value: data.data?.queueVolume ?? 0,
                },
              ]}
            />
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <AnalyticsBarCard
              title="Bookings created by day"
              empty="No booking activity has been recorded for this period."
              data={data.data?.bookingsByDay ?? []}
              xKey="day"
            />
            <AnalyticsBarCard
              title="Queue volume by hour"
              empty="No queue activity has been recorded for this period."
              data={data.data?.queueByHour ?? []}
              xKey="hour"
            />
          </div>
        </div>
      )}
    </section>
  );
}
function MetricPanel({
  title,
  items,
  accent,
}: {
  title: string;
  items: { label: string; value: number | string }[];
  accent: string;
}) {
  return (
    <div className="surface-card rounded-[1.55rem] p-5">
      <div className="flex items-center gap-3">
        <span className={`h-2.5 w-2.5 rounded-full bg-current ${accent}`} />
        <p className="font-bold">{title}</p>
      </div>
      <div className="mt-5 divide-y">
        {items.map(item => (
          <div
            key={item.label}
            className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
          >
            <span className="text-sm text-muted-foreground">{item.label}</span>
            <span className="metric-value text-lg font-bold">{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
function AnalyticsBarCard({
  title,
  empty,
  data,
  xKey,
}: {
  title: string;
  empty: string;
  data: Array<{ day?: string; hour?: number; volume: number }>;
  xKey: "day" | "hour";
}) {
  return (
    <div className="surface-card min-w-0 rounded-[1.55rem] p-4 sm:p-5">
      <p className="font-bold">{title}</p>
      <div className="mt-5 h-64 min-w-0">
        {data.length ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <CartesianGrid
                vertical={false}
                strokeDasharray="4 4"
                stroke="var(--border)"
              />
              <XAxis dataKey={xKey} tickLine={false} axisLine={false} />
              <YAxis allowDecimals={false} tickLine={false} axisLine={false} />
              <Tooltip />
              <Bar
                dataKey="volume"
                fill="var(--signal-blue)"
                radius={[8, 8, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <ChartEmpty icon={BarChart3} text={empty} />
        )}
      </div>
    </div>
  );
}

function MerchantNotifications({ businessId }: { businessId: string | null }) {
  const notes = trpc.notifications.list.useQuery({ businessId: businessId ?? undefined }, { enabled: Boolean(businessId) });
  const read = trpc.notifications.markRead.useMutation({
    onSuccess: () => notes.refetch(),
  });
  return (
    <section>
      <WorkspaceTitle
        eyebrow="Operations inbox"
        title="The updates that deserve attention."
        detail="Real operational events appear here for the authenticated business workspace."
      />
      <div className="mt-8 space-y-3">
        {notes.data?.length ? (
          notes.data.map(note => (
            <button
              key={note.id}
              type="button"
              onClick={() =>
                !note.readAt && read.mutate({ notificationId: note.id })
              }
              className={`surface-card w-full rounded-[1.3rem] p-5 text-left transition-all hover:-translate-y-px ${note.readAt ? "" : "border-primary/30 bg-primary/5"}`}
            >
              <div className="flex gap-3">
                <span className="signal-orb h-9 w-9 shrink-0">
                  <Bell className="h-4 w-4" />
                </span>
                <div>
                  <p className="font-bold">{note.title}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {note.message}
                  </p>
                </div>
              </div>
            </button>
          ))
        ) : (
          <div className="empty-illustration surface-card rounded-[1.55rem] p-10 text-center text-sm text-muted-foreground">
            No operational events have created notifications yet.
          </div>
        )}
      </div>
    </section>
  );
}
function BusinessSettings({
  business,
}: {
  business:
    | {
        id: string;
        name: string;
        category: string;
        preset?: BusinessPresetId;
        description: string | null;
        area: string | null;
        phone: string | null;
        timezone: string;
        defaultServiceDurationMinutes: number;
        settings: Record<string, unknown> | null;
      }
    | undefined;
}) {
  const [description, setDescription] = useState(business?.description ?? "");
  const [category, setCategory] = useState(business?.category ?? "");
  const [preset, setPreset] = useState<BusinessPresetId>(getBusinessPreset(business?.preset).id);
  const update = trpc.businesses.update.useMutation({
    onSuccess: () => toast.success("Business settings saved."),
    onError: error => toast.error(error.message),
  });
  if (!business) return null;
  return (
    <section className="max-w-3xl">
      <WorkspaceTitle
        eyebrow="Business profile"
        title="Keep customer information current."
        detail="This copy appears in the real customer discovery and business-detail experience."
      />
      <div className="surface-card mt-8 rounded-[1.55rem] p-6">
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label="Business name">
            <Input
              disabled
              className="field-polish h-11"
              value={business.name}
            />
          </FormField>
          <FormField label="Category">
            <Input className="field-polish h-11" value={category} onChange={event => setCategory(event.target.value)} />
          </FormField>
        </div>
        <FormField label="Business type">
          <select value={preset} className="field-polish mt-2 h-11 w-full border bg-background px-3 text-sm" onChange={event => {
            const next = event.target.value as BusinessPresetId;
            const currentDefault = getBusinessPreset(preset).defaultCategory;
            const nextDefault = BUSINESS_PRESETS[next].defaultCategory;
            setPreset(next);
            if (category === currentDefault && nextDefault) setCategory(nextDefault);
          }}>
            {BUSINESS_PRESET_IDS.map(value => <option key={value} value={value}>{BUSINESS_PRESETS[value].label}</option>)}
          </select>
          <p className="mt-1.5 text-xs leading-5 text-muted-foreground">Changing this updates suggested labels and setup guidance. Existing services, resources, bookings, and schedules stay as they are.</p>
        </FormField>
        <FormField label="Customer-facing description">
          <Textarea
            className="field-polish mt-2 min-h-32"
            value={description}
            onChange={event => setDescription(event.target.value)}
            placeholder="Describe your business"
          />
        </FormField>
        <Button
          className="mt-6"
          loading={update.isPending}
          onClick={() =>
            update.mutate({ businessId: business.id, changes: { description, category, preset } })
          }
        >
          {update.isPending ? "Saving changes…" : "Save changes"}
          <Check className="h-4 w-4" />
        </Button>
      </div>
      <QueueStageColorSettings
        businessId={business.id}
        businessName={business.name}
        businessCategory={business.category}
        settings={business.settings}
      />
      <BusinessSchedulingSettings businessId={business.id} timezone={business.timezone} settings={business.settings} />
      <DeleteAccountAction className="mt-8" />
    </section>
  );
}

function BusinessSchedulingSettings({ businessId, timezone, settings }: { businessId: string; timezone: string; settings: Record<string, unknown> | null }) {
  const utils = trpc.useUtils();
  const exceptions = trpc.scheduleExceptions.list.useQuery({ businessId });
  const configured = settings?.bookingLimits && typeof settings.bookingLimits === "object" ? settings.bookingLimits as Record<string, unknown> : {};
  const [limits, setLimits] = useState({
    minimumAdvanceMinutes: configured.minimumAdvanceMinutes == null ? "" : String(configured.minimumAdvanceMinutes),
    maximumAdvanceDays: configured.maximumAdvanceDays == null ? "" : String(configured.maximumAdvanceDays),
    maximumBookingsPerCustomerPerDay: configured.maximumBookingsPerCustomerPerDay == null ? "" : String(configured.maximumBookingsPerCustomerPerDay),
  });
  const [exception, setException] = useState({ kind: "closed" as "closed" | "special_hours", date: "", startsAt: "09:00", endsAt: "17:00", allDay: true, reason: "" });
  const updateLimits = trpc.businesses.updateBookingLimits.useMutation({
    onSuccess: () => {
      utils.businesses.mine.invalidate();
      toast.success("Booking limits saved.");
    },
    onError: error => toast.error(error.message),
  });
  const createException = trpc.scheduleExceptions.create.useMutation({
    onSuccess: () => {
      utils.scheduleExceptions.list.invalidate({ businessId });
      utils.slots.listPublic.invalidate();
      toast.success(exception.kind === "closed" ? "Closure saved." : "Special opening hours saved.");
      setException(current => ({ ...current, reason: "" }));
    },
    onError: error => toast.error(error.message),
  });
  const deactivateException = trpc.scheduleExceptions.deactivate.useMutation({
    onSuccess: () => {
      utils.scheduleExceptions.list.invalidate({ businessId });
      utils.slots.listPublic.invalidate();
      toast.success("Schedule change deactivated.");
    },
    onError: error => toast.error(error.message),
  });
  const saveLimits = () => updateLimits.mutate({
    businessId,
    minimumAdvanceMinutes: limits.minimumAdvanceMinutes === "" ? null : Number(limits.minimumAdvanceMinutes),
    maximumAdvanceDays: limits.maximumAdvanceDays === "" ? null : Number(limits.maximumAdvanceDays),
    maximumBookingsPerCustomerPerDay: limits.maximumBookingsPerCustomerPerDay === "" ? null : Number(limits.maximumBookingsPerCustomerPerDay),
  });
  const formatDateTime = (value: Date) => new Intl.DateTimeFormat(undefined, { timeZone: timezone, dateStyle: "medium", timeStyle: "short" }).format(value);
  return (
    <section className="surface-card mt-8 max-w-3xl rounded-[1.55rem] p-6">
      <h2 className="text-lg font-bold">Closures and booking limits</h2>
      <p className="mt-1 text-sm text-muted-foreground">Dated changes use the business timezone. Leave a limit blank to keep bookings unrestricted.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <FormField label="Minimum advance (minutes)"><Input type="number" min="0" max="10080" value={limits.minimumAdvanceMinutes} onChange={event => setLimits({ ...limits, minimumAdvanceMinutes: event.target.value })} placeholder="No minimum" /></FormField>
        <FormField label="Maximum advance (days)"><Input type="number" min="0" max="365" value={limits.maximumAdvanceDays} onChange={event => setLimits({ ...limits, maximumAdvanceDays: event.target.value })} placeholder="No maximum" /></FormField>
        <FormField label="Bookings per customer / day"><Input type="number" min="1" max="30" value={limits.maximumBookingsPerCustomerPerDay} onChange={event => setLimits({ ...limits, maximumBookingsPerCustomerPerDay: event.target.value })} placeholder="No limit" /></FormField>
      </div>
      <Button className="mt-4" loading={updateLimits.isPending} onClick={saveLimits}>{updateLimits.isPending ? "Saving limits…" : "Save limits"}</Button>
      <div className="mt-7 border-t border-border/70 pt-6">
        <h3 className="font-bold">Add a dated schedule change</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <FormField label="Change type"><select className="field-polish h-11 w-full border bg-background px-3 text-sm" value={exception.kind} onChange={event => setException({ ...exception, kind: event.target.value as "closed" | "special_hours", allDay: event.target.value === "closed" })}><option value="closed">Closed</option><option value="special_hours">Special opening hours</option></select></FormField>
          <FormField label="Date"><Input type="date" value={exception.date} onChange={event => setException({ ...exception, date: event.target.value })} /></FormField>
        </div>
        {exception.kind === "closed" ? <label className="mt-4 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={exception.allDay} onChange={event => setException({ ...exception, allDay: event.target.checked })} />Close for the full day</label> : null}
        {!exception.allDay || exception.kind === "special_hours" ? <div className="mt-4 grid gap-4 sm:grid-cols-2"><FormField label="Opens / closure starts"><Input type="time" value={exception.startsAt} onChange={event => setException({ ...exception, startsAt: event.target.value })} /></FormField><FormField label="Closes / closure ends"><Input type="time" value={exception.endsAt} onChange={event => setException({ ...exception, endsAt: event.target.value })} /></FormField></div> : null}
        <FormField label="Internal note (optional)"><Input className="mt-4" value={exception.reason} maxLength={240} onChange={event => setException({ ...exception, reason: event.target.value })} placeholder="For your team only" /></FormField>
        <Button className="mt-4" disabled={!exception.date} loading={createException.isPending} onClick={() => createException.mutate({ businessId, kind: exception.kind, date: exception.date, startsAt: exception.startsAt, endsAt: exception.endsAt, allDay: exception.allDay, reason: exception.reason || undefined })}>{createException.isPending ? "Saving schedule…" : exception.kind === "closed" ? "Save closure" : "Save special hours"}</Button>
      </div>
      <div className="mt-7 border-t border-border/70 pt-6">
        <h3 className="font-bold">Upcoming schedule changes</h3>
        {exceptions.data?.length ? <ul className="mt-3 space-y-2">{exceptions.data.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 p-3 text-sm"><div><p className="font-semibold">{item.kind === "closed" ? "Closed" : "Special hours"} · {formatDateTime(item.startsAt)} – {formatDateTime(item.endsAt)}</p>{item.reason ? <p className="mt-0.5 text-muted-foreground">{item.reason}</p> : null}{item.isActive === "no" ? <span className="text-xs text-muted-foreground">Inactive</span> : null}</div>{item.isActive === "yes" ? <Button variant="outline" size="sm" loading={deactivateException.isPending} onClick={() => deactivateException.mutate({ businessId, exceptionId: item.id })}>Deactivate</Button> : null}</li>)}</ul> : <p className="mt-2 text-sm text-muted-foreground">No dated changes have been configured.</p>}
      </div>
    </section>
  );
}

function AdminStrip() {
  const stats = trpc.admin.platformStatistics.useQuery();
  return (
    <div className="mt-7 rounded-[1.4rem] border border-primary/20 bg-primary/5 p-5">
      <p className="text-sm font-bold text-primary">Administrator summary</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Platform totals are derived from persisted platform records.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {stats.data ? (
          Object.entries(stats.data).map(([key, value]) => (
            <Badge key={key} variant="secondary">
              {key.replace(/[A-Z]/g, letter => ` ${letter.toLowerCase()}`)}:{" "}
              {value}
            </Badge>
          ))
        ) : (
          <Badge variant="secondary">Loading platform totals</Badge>
        )}
      </div>
    </div>
  );
}
function OperationalHistory({ businessId }: { businessId: string }) {
  const history = trpc.history.list.useQuery({ businessId });
  return (
    <section>
      <WorkspaceTitle
        eyebrow="Audit trail"
        title="Every operational action, in order."
        detail="A tenant-scoped record of the events that move your operation."
      />
      <div className="surface-card mt-8 overflow-hidden rounded-[1.55rem]">
        {history.data?.length ? (
          <div className="divide-y">
            {history.data.map(({ event, actor }) => (
              <div key={event.id} className="flex items-start gap-4 p-5">
                <span className="signal-orb mt-0.5 h-9 w-9 shrink-0">
                  <ListChecks className="h-3.5 w-3.5" />
                </span>
                <div>
                  <p className="font-bold capitalize">
                    {event.eventType.replaceAll("_", " ")}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {actor?.name || "System event"} ·{" "}
                    {new Date(event.occurredAt).toLocaleString()}
                  </p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-illustration p-10 text-center text-sm text-muted-foreground">
            No operational events have been created for this business yet.
          </div>
        )}
      </div>
    </section>
  );
}
function AdminRecords() {
  const { user } = useAuth();
  const records = trpc.admin.records.useQuery(undefined, {
    enabled: user?.role === "admin",
  });
  if (user?.role !== "admin")
    return (
      <section className="empty-illustration surface-card rounded-[1.55rem] p-10 text-center">
        <p className="font-bold">Administrator access is required.</p>
      </section>
    );
  return (
    <section>
      <WorkspaceTitle
        eyebrow="Platform review"
        title="Accounts and businesses."
        detail="Read-only platform review for authorized administrators."
      />
      <div className="mt-8 grid gap-5 xl:grid-cols-2">
        <RecordPanel title="Recent accounts">
          {records.data?.accounts.length ? (
            records.data.accounts.map(account => (
              <div key={account.id} className="border-b p-4 last:border-0">
                <p className="font-bold">{account.name || "Unnamed account"}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {account.email || "No email"} · {account.role}
                </p>
              </div>
            ))
          ) : (
            <div className="p-6 text-sm text-muted-foreground">
              No account records.
            </div>
          )}
        </RecordPanel>
        <RecordPanel title="Businesses">
          {records.data?.businesses.length ? (
            records.data.businesses.map(({ business, owner }) => (
              <div key={business.id} className="border-b p-4 last:border-0">
                <p className="font-bold">{business.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {business.category} · Owner:{" "}
                  {owner.name || owner.email || "Unknown"}
                </p>
              </div>
            ))
          ) : (
            <div className="p-6 text-sm text-muted-foreground">
              No business records.
            </div>
          )}
        </RecordPanel>
      </div>
    </section>
  );
}
function RecordPanel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="surface-card overflow-hidden rounded-[1.55rem]">
      <div className="border-b px-5 py-4 font-bold">{title}</div>
      {children}
    </div>
  );
}
function FormField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="grid gap-2 text-sm font-bold">
      <Label className="text-muted-foreground">{label}</Label>
      {children}
    </label>
  );
}
