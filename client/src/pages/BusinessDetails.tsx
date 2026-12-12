import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRoute, Link } from "wouter";
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Loader2,
  MapPin,
  Radio,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { startLogin } from "@/const";
import { toast } from "sonner";
import { useRealtime, type QueueSyncRealtimeEvent } from "@/hooks/useRealtime";
import LiveFlow from "@/components/LiveFlow";
import {
  MotionItem,
  MotionReveal,
  MotionStagger,
} from "@/components/MotionReveal";
import { CustomerExperienceSurface } from "@/components/ExperienceSurface";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { QueueSnapshot, ServiceIntakeField } from "../../../shared/types";
import { getBusinessPreset, type BusinessPresetId } from "@shared/businessPresets";

function BusinessDetailsContent() {
  const [, params] = useRoute("/business/:businessId");
  const businessId = params?.businessId ?? "";
  const { isAuthenticated, user } = useAuth();
  const today = useMemo(() => new Date(), []);
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(
    null
  );
  const [selectedProfessionalId, setSelectedProfessionalId] = useState("");
  const [partySize, setPartySize] = useState(1);
  const [diningSection, setDiningSection] = useState("");
  const [reservationDate, setReservationDate] = useState(() => {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  });
  const [specialRequests, setSpecialRequests] = useState("");
  const [journey, setJourney] = useState<"booking" | "queue" | null>(null);
  const [queueConfirmation, setQueueConfirmation] =
    useState<QueueSnapshot | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<{
    id: string;
    resourceId?: string;
    serviceId?: string | null;
    startsAt: Date;
    endsAt: Date;
  } | null>(null);
  const [confirmation, setConfirmation] = useState<{
    startsAt: Date;
    endsAt: Date;
    status: string;
    partySize: number;
    serviceName: string;
    professionalName: string;
  } | null>(null);
  const details = trpc.businesses.get.useQuery(
    { businessId },
    { enabled: Boolean(businessId) }
  );
  const slots = trpc.slots.listPublic.useQuery(
    {
      businessId,
      from: today,
      to: new Date(today.getTime() + 1000 * 60 * 60 * 24 * 14),
      serviceId: selectedServiceId ?? undefined,
      partySize,
      diningSection: diningSection || undefined,
      professionalResourceId: selectedProfessionalId || undefined,
    },
    { enabled: Boolean(businessId) }
  );
  const utils = trpc.useUtils();
  const invalidate = useCallback((event?: QueueSyncRealtimeEvent) => {
    if (event?.event !== "resource:updated" && event?.event !== "connection:restored") return;
    void utils.businesses.get.invalidate({ businessId });
    void utils.slots.listPublic.invalidate();
  }, [businessId, utils]);
  useRealtime(businessId, invalidate);
  const book = trpc.bookings.create.useMutation({
    onSuccess: booking => {
      toast.success(booking.status === "pending" ? "Reservation request sent." : "Booking confirmed and saved to your account.");
      setConfirmation({
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        status: booking.status,
        partySize: booking.partySize,
        serviceName: details.data?.services.find(service => service.id === booking.serviceId)?.name ?? "",
        professionalName: details.data?.resources.find(row => row.id === booking.resourceId)?.name ?? "",
      });
      setSelectedSlot(null);
      utils.bookings.mine.invalidate();
      utils.slots.listPublic.invalidate();
    },
    onError: error => toast.error(error.message),
  });
  const join = trpc.queue.join.useMutation({
    onSuccess: result => {
      sessionStorage.setItem("queuesync-active-business", businessId);
      setQueueConfirmation(result.snapshot);
      toast.success(
        `You joined the live queue. Position ${result.snapshot.position ?? "updated"}.`
      );
      utils.queue.mine.invalidate();
    },
    onError: error => toast.error(error.message),
  });
  if (details.isLoading)
    return (
      <PageShell>
        <main className="py-10 sm:py-14">
          <div className="h-80 animate-pulse rounded-[1.8rem] bg-muted" />
        </main>
      </PageShell>
    );
  if (!details.data)
    return (
      <PageShell>
        <main className="py-14 sm:py-20">
          <div className="empty-illustration surface-card mx-auto max-w-xl rounded-[1.8rem] p-8 text-center sm:p-12">
            <span className="signal-orb mx-auto h-14 w-14">
              <Building2Placeholder />
            </span>
            <p className="mt-6 text-xl font-bold">
              This business is not available.
            </p>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
              The business may no longer be public, or its details are being
              updated.
            </p>
            <Button asChild className="mt-6">
              <Link href="/explore">Return to explore</Link>
            </Button>
          </div>
        </main>
      </PageShell>
    );
  const { business, resources, schedules, services, assignments } =
    details.data;
  const preset = getBusinessPreset(business.preset);
  const serviceNoun = preset.id === "RESTAURANT" ? "dining service" : preset.id === "CUSTOM" || preset.id === "SALON" ? "service" : "appointment type";
  const visitChoice = preset.id === "RESTAURANT" ? "reservation" : preset.id === "CUSTOM" ? "visit" : "appointment";
  const selectedService = services.find(
    service => service.id === selectedServiceId
  );
  const selectedServiceResourceId = selectedServiceId
    ? assignments.find(
        assignment =>
          assignment.service.id === selectedServiceId &&
          assignment.resource.status === "available" &&
          (!(["CLINIC", "SALON"] as const).includes(preset.id as "CLINIC" | "SALON") || Boolean(assignment.resource.specialty))
      )?.resource.id
    : undefined;
  const availableSlots = (slots.data ?? []).filter(({ slot, resource }) =>
    resource.status !== "offline" && resource.status !== "maintenance" &&
    (!(["RESTAURANT", "CLINIC", "SALON"] as const).includes(preset.id as "RESTAURANT" | "CLINIC" | "SALON") || new Date(slot.startsAt).toDateString() === new Date(`${reservationDate}T00:00:00`).toDateString()) &&
    (!diningSection || resource.diningSection === diningSection)
  );
  const professionals = resources.filter(resource => Boolean(resource.specialty) && resource.status !== "offline" && resource.status !== "maintenance");
  const restaurantSections = [...new Set(resources.map(resource => resource.diningSection).filter((section): section is string => Boolean(section)))].sort();
  const displayedSlots = preset.id === "RESTAURANT" || preset.id === "SALON"
    ? [...new Map(availableSlots.map(row => [`${row.slot.startsAt.getTime()}-${row.slot.endsAt.getTime()}-${row.service?.name ?? "any"}`, row])).values()]
    : availableSlots;
  const chooseService = (serviceId: string | null) => {
    setSelectedServiceId(serviceId);
    setSelectedProfessionalId("");
    setSelectedSlot(null);
    setConfirmation(null);
    setQueueConfirmation(null);
    setJourney(null);
  };
  const chooseJourney = (nextJourney: "booking" | "queue") => {
    setJourney(nextJourney);
    setConfirmation(null);
    setQueueConfirmation(null);
  };
  return (
    <PageShell>
      <main className="py-6 sm:py-10 lg:py-12">
        <Link
          href="/explore"
          className="group inline-flex min-h-10 items-center gap-2 text-sm font-bold text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
          Back to businesses
        </Link>
        <div className="mx-auto mt-5 max-w-5xl space-y-6 lg:mt-7 lg:space-y-8">
          <section className="min-w-0 space-y-6">
            <MotionReveal>
              <div className="business-hero-record surface-card relative overflow-hidden rounded-[1.8rem] p-4 sm:p-8">
                <div className="absolute right-0 top-0 h-40 w-40 rounded-full bg-primary/10 blur-3xl" />
                <div className="relative flex min-w-0 items-start justify-between gap-3 sm:gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className="rounded-lg">{business.category}</Badge>
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--live)]">
                        <i className="status-dot status-dot-pulse" />
                        Availability updates live
                      </span>
                    </div>
                    <h1 className="display-font mt-5 break-words text-[clamp(2.4rem,6vw,4rem)] font-bold leading-[.98] tracking-[-.065em]">
                      {business.name}
                    </h1>
                    <p className="mt-5 max-w-2xl text-[15px] leading-7 text-muted-foreground sm:text-base">
                      {business.description ||
                        "This business is preparing its public service information."}
                    </p>
                  </div>
                  <span className="signal-orb h-12 w-12 shrink-0">
                    <Sparkles className="h-5 w-5" />
                  </span>
                </div>
                <div className="relative mt-7 grid min-w-0 gap-3 border-t pt-5 text-sm text-muted-foreground lg:grid-cols-2">
                  <InfoRow
                    icon={MapPin}
                    label={
                      business.area ||
                      business.address ||
                      "Location shared by business"
                    }
                  />
                  <InfoRow
                    icon={Clock3}
                    label={
                      schedules.length
                        ? `${schedules.length} operating schedule${schedules.length === 1 ? "" : "s"} configured`
                        : "Operating schedule not yet published"
                    }
                  />
                </div>
              </div>
            </MotionReveal>
            {services.length ? (
              <MotionReveal delay={0.04}>
                <div className="flex min-w-0 flex-col items-start justify-between gap-3 sm:flex-row sm:items-end">
                  <div className="min-w-0">
                    <div className="section-kicker">Step 1 · {preset.serviceLabel}</div>
                    <h2 className="display-font mt-3 text-3xl font-bold tracking-[-.045em]">
                      {preset.id === "RESTAURANT" ? "What would you like to eat?" : preset.id === "CUSTOM" ? "What do you need?" : "What would you like to book?"}
                    </h2>
                    <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                      {(preset.id === "CLINIC" || preset.id === "SALON") ? `Choose a ${serviceNoun} to see available professionals.` : `Choose a ${serviceNoun}, or select no preference to see all published times.`}
                    </p>
                  </div>
                  <Badge variant="secondary" className="shrink-0">{services.length} available</Badge>
                </div>
                <MotionStagger className="mt-5 grid min-w-0 gap-3 lg:grid-cols-2">
                  {preset.id !== "CLINIC" && preset.id !== "SALON" ? <MotionItem>
                    <button
                      type="button"
                      aria-pressed={selectedServiceId === null}
                      onClick={() => chooseService(null)}
                      className={`surface-card min-w-0 w-full rounded-[1.35rem] p-4 text-left transition-all sm:p-5 ${selectedServiceId === null ? "border-primary bg-primary/8 ring-2 ring-primary/15" : "hover:-translate-y-px hover:border-primary/30"}`}
                    >
                      <p className="font-bold">No preference</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Browse all published times or join without a service.
                      </p>
                    </button>
                  </MotionItem> : null}
                  {services.map(service => (
                    <MotionItem key={service.id}>
                      <button
                        type="button"
                        aria-pressed={selectedServiceId === service.id}
                        onClick={() => chooseService(service.id)}
                        className={`surface-card min-w-0 w-full rounded-[1.35rem] p-4 text-left transition-all sm:p-5 ${selectedServiceId === service.id ? "border-primary bg-primary/8 ring-2 ring-primary/15" : "hover:-translate-y-px hover:border-primary/30"}`}
                      >
                        <div className="flex min-w-0 items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="break-words font-bold">{service.name}</p>
                            <p className="mt-1 break-words text-sm text-muted-foreground">
                              {service.description ||
                                "Configured service offering"}
                            </p>
                          </div>
                          <Badge className="h-fit">
                            {service.durationMinutes} min
                          </Badge>
                        </div>
                        <p className="mt-5 text-xs font-bold uppercase tracking-[.12em] text-muted-foreground">
                          Capacity {service.capacity}
                          {service.priceCents !== null
                            ? ` · ₹${(service.priceCents / 100).toFixed(2)}`
                            : ""}
                        </p>
                      </button>
                    </MotionItem>
                  ))}
                </MotionStagger>
              </MotionReveal>
            ) : null}
            <section className="surface-card rounded-[1.35rem] p-4 sm:p-5">
              <p className="section-kicker">Step {services.length ? 2 : 1} · Choose how to continue</p>
              <h2 className="display-font mt-2 text-2xl font-bold tracking-[-.04em]">
                How would you like to continue your {visitChoice}?
              </h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  aria-pressed={journey === "booking"}
                  onClick={() => chooseJourney("booking")}
                  className={`surface-card flex min-h-24 items-center justify-between gap-4 rounded-2xl p-4 text-left transition-all hover:-translate-y-px hover:border-primary/40 ${journey === "booking" ? "border-primary bg-primary/8 ring-2 ring-primary/15" : ""}`}
                >
                  <span>
                    <span className="block font-bold">{preset.id === "RESTAURANT" ? "Reserve a time" : preset.id === "CUSTOM" ? "Book ahead" : "Book an appointment"}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">
                      Pick a published time and resource.
                    </span>
                  </span>
                  <CalendarDays className="h-5 w-5 shrink-0 text-primary" />
                </button>
                <button
                  type="button"
                  aria-pressed={journey === "queue"}
                  onClick={() => chooseJourney("queue")}
                  className={`surface-card flex min-h-24 items-center justify-between gap-4 rounded-2xl p-4 text-left transition-all hover:-translate-y-px hover:border-primary/40 ${journey === "queue" ? "border-primary bg-primary/8 ring-2 ring-primary/15" : ""}`}
                >
                  <span>
                    <span className="block font-bold">{preset.id === "RESTAURANT" ? "Join the walk-in queue" : preset.id === "CLINIC" ? "Register as a walk-in" : preset.id === "SALON" ? "Join the walk-in queue" : "Join the live queue"}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">
                      Join the current queue; service choice is optional.
                    </span>
                  </span>
                  <Radio className="h-5 w-5 shrink-0 text-primary" />
                </button>
              </div>
            </section>

            {journey === "booking" ? (
              <BookingPanel
                selectedSlot={selectedSlot}
                setSelectedSlot={setSelectedSlot}
                slots={{
                  isLoading: slots.isLoading,
                  isError: slots.isError,
                  data: availableSlots,
                  refetch: slots.refetch,
                }}
                displayedSlots={displayedSlots}
                isAuthenticated={isAuthenticated}
                customerIdentity={user?.name || user?.email || "your QueueSync account"}
                book={book}
                businessId={businessId}
                serviceId={selectedServiceId ?? undefined}
                partySize={partySize}
                setPartySize={setPartySize}
                diningSection={diningSection}
                setDiningSection={setDiningSection}
                restaurantSections={restaurantSections}
                professionals={professionals}
                selectedProfessionalId={selectedProfessionalId}
                setSelectedProfessionalId={setSelectedProfessionalId}
                restaurantSetupReady={services.length > 0 && resources.length > 0 && schedules.length > 0 && (preset.id === "CLINIC" ? professionals.length > 0 && schedules.some(schedule => !schedule.resourceId) && services.every(service => assignments.some(assignment => assignment.service.id === service.id && Boolean(assignment.resource.specialty))) : preset.id === "SALON" ? professionals.length > 0 && schedules.some(schedule => !schedule.resourceId) && professionals.every(professional => schedules.some(schedule => schedule.resourceId === professional.id)) && services.every(service => assignments.some(assignment => assignment.service.id === service.id && Boolean(assignment.resource.specialty))) : true)}
                reservationDate={reservationDate}
                setReservationDate={setReservationDate}
                specialRequests={specialRequests}
                setSpecialRequests={setSpecialRequests}
                preset={preset.id}
                confirmation={confirmation}
                onBookAnother={() => setConfirmation(null)}
              />
            ) : null}

            {journey === "queue" ? (
              queueConfirmation ? (
                <QueueJoinConfirmation
                  snapshot={queueConfirmation}
                  onBack={() => {
                    setQueueConfirmation(null);
                    setJourney(null);
                  }}
                />
              ) : (
                <QueueJoinPanel
                  isAuthenticated={isAuthenticated}
                  join={join}
                  businessId={businessId}
                  preset={preset.id}
                  serviceId={selectedServiceId ?? undefined}
                  resourceId={selectedServiceResourceId}
                  serviceName={selectedService?.name}
                  intakeFields={selectedService?.intakeFields ?? []}
                  schedules={schedules}
                  timeZone={business.timezone}
                />
              )
            ) : null}

            <details className="surface-card rounded-[1.35rem] p-4 sm:p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-bold marker:hidden">
                <span>
                <span className="block">{preset.resourceLabel}</span>
                  <span className="mt-1 block text-sm font-normal text-muted-foreground">
                    See the public resources used for available times.
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </summary>
              <div className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2">
                {resources.length ? resources.map(resource => (
                  <article key={resource.id} className="rounded-xl border bg-background/50 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-bold">{resource.name}</p>
                        <p className="mt-1 text-sm text-muted-foreground">{resource.resourceType}</p>
                      </div>
                      <Badge variant={resource.status === "available" ? "default" : "secondary"} className="shrink-0 capitalize">
                        {resource.status.replace("_", " ")}
                      </Badge>
                    </div>
                  </article>
                )) : (
                  <div className="empty-illustration rounded-xl border border-dashed bg-card/65 p-5 text-sm leading-6 text-muted-foreground sm:col-span-2">
                    This business has not published customer-facing resources yet.
                  </div>
                )}
              </div>
            </details>
          </section>
        </div>
      </main>
    </PageShell>
  );
}

function PageShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="business-event-record customer-event-canvas min-h-screen overflow-x-clip">
      <div className="container">{children}</div>
    </div>
  );
}
function InfoRow({
  icon: Icon,
  label,
}: {
  icon: typeof MapPin;
  label: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2 rounded-xl bg-secondary/60 px-3 py-2.5">
      <Icon className="h-4 w-4 shrink-0 text-primary" />
      <span className="truncate">{label}</span>
    </span>
  );
}
function Building2Placeholder() {
  return <UsersRound className="h-5 w-5" />;
}

export default function BusinessDetails() {
  return (
    <CustomerExperienceSurface page="business">
      <BusinessDetailsContent />
    </CustomerExperienceSurface>
  );
}
type PublicSlotRow = {
  slot: {
    id: string;
    resourceId: string;
    serviceId: string | null;
    startsAt: Date;
    endsAt: Date;
  };
  resource: { name: string; status: string; diningSection: string | null; specialty?: string | null };
  service: { name: string } | null;
};

function BookingPanel({
  selectedSlot,
  setSelectedSlot,
  slots,
  displayedSlots,
  isAuthenticated,
  customerIdentity,
  book,
  businessId,
  serviceId,
  partySize,
  setPartySize,
  diningSection,
  setDiningSection,
  restaurantSections,
  professionals,
  selectedProfessionalId,
  setSelectedProfessionalId,
  restaurantSetupReady,
  reservationDate,
  setReservationDate,
  specialRequests,
  setSpecialRequests,
  preset,
  confirmation,
  onBookAnother,
}: {
  selectedSlot: {
    id: string;
    resourceId?: string;
    serviceId?: string | null;
    startsAt: Date;
    endsAt: Date;
  } | null;
  setSelectedSlot: (slot: {
    id: string;
    resourceId?: string;
    serviceId?: string | null;
    startsAt: Date;
    endsAt: Date;
  } | null) => void;
  slots: {
    isLoading: boolean;
    isError: boolean;
    data?: PublicSlotRow[];
    refetch: () => Promise<unknown>;
  };
  displayedSlots: PublicSlotRow[];
  isAuthenticated: boolean;
  customerIdentity: string;
  book: ReturnType<typeof trpc.bookings.create.useMutation>;
  businessId: string;
  serviceId?: string;
  partySize: number;
  setPartySize: (size: number) => void;
  diningSection: string;
  setDiningSection: (section: string) => void;
  restaurantSections: string[];
  professionals: Array<{ id: string; name: string; specialty: string | null }>;
  selectedProfessionalId: string;
  setSelectedProfessionalId: (id: string) => void;
  restaurantSetupReady: boolean;
  reservationDate: string;
  setReservationDate: (date: string) => void;
  specialRequests: string;
  setSpecialRequests: (text: string) => void;
  preset: BusinessPresetId;
  confirmation: { startsAt: Date; endsAt: Date; status: string; partySize: number; serviceName: string; professionalName: string } | null;
  onBookAnother: () => void;
}) {
  const reducedMotion = useReducedMotion();
  if (confirmation)
    return (
      <motion.section
        initial={reducedMotion ? false : { opacity: 0, y: 12, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className="surface-card overflow-hidden rounded-[1.55rem] border-primary/25"
      >
        <div className="bg-primary px-5 py-6 text-primary-foreground">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/15">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <p className="mt-5 text-xs font-extrabold uppercase tracking-[.16em] text-primary-foreground/70">
            {preset === "RESTAURANT" && confirmation.status === "pending" ? "Reservation request sent" : preset === "RESTAURANT" ? "Reservation confirmed" : preset === "CUSTOM" ? "Booking confirmed" : "Appointment confirmed"}
          </p>
          <h2 className="display-font mt-2 text-2xl font-bold tracking-[-.04em]">
            {preset === "RESTAURANT" && confirmation.status === "pending" ? "The restaurant will confirm your table." : preset === "RESTAURANT" ? "Your reservation is saved." : preset === "CUSTOM" ? "Your time is booked." : "Your appointment is saved."}
          </h2>
        </div>
        <div className="p-5">
          <p className="rounded-xl bg-secondary p-4 text-sm leading-6 text-secondary-foreground">
            {new Date(confirmation.startsAt).toLocaleString([], {
              dateStyle: "full",
              timeStyle: "short",
            })}{" "}
            to{" "}
            {new Date(confirmation.endsAt).toLocaleTimeString([], {
              timeStyle: "short",
            })}
          </p>
          {preset === "RESTAURANT" ? <p className="mt-3 rounded-xl border p-4 text-sm font-semibold">{confirmation.partySize} guest{confirmation.partySize === 1 ? "" : "s"} · Status: {confirmation.status}</p> : null}
          {preset === "CLINIC" || preset === "SALON" ? <div className="mt-3 rounded-xl border p-4 text-sm"><p className="font-bold">{confirmation.serviceName || "Appointment"}</p><p className="mt-1 text-muted-foreground">{confirmation.professionalName ? `Professional: ${confirmation.professionalName}` : "Professional assignment confirmed"} · Status: {confirmation.status}</p></div> : null}
          <div className="mt-5 grid gap-2">
            <Button asChild>
              <Link href="/my-bookings">View my bookings</Link>
            </Button>
            <Button variant="outline" onClick={onBookAnother}>
              Book another time
            </Button>
          </div>
        </div>
      </motion.section>
    );
  return (
    <section className="surface-card rounded-[1.55rem] p-5">
      <div className="flex items-center gap-3">
        <span className="signal-orb h-10 w-10 shrink-0">
          <CalendarDays className="h-4 w-4" />
        </span>
        <div>
          <p className="font-bold">{preset === "RESTAURANT" ? "Reserve a time" : preset === "CUSTOM" ? "Book ahead" : "Book an appointment"}</p>
          <p className="text-sm text-muted-foreground">
            Reserve a verified time
          </p>
        </div>
      </div>
      {preset === "RESTAURANT" ? <div className="mt-5 grid gap-3 sm:grid-cols-3"><label className="grid gap-2 text-sm font-semibold">Reservation date<Input type="date" min={new Date().toISOString().slice(0, 10)} max={new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10)} value={reservationDate} onChange={event => { setReservationDate(event.target.value); setSelectedSlot(null); }} /></label><label className="grid gap-2 text-sm font-semibold">Guests<Input aria-label="Number of guests" type="number" min="1" max="100" value={partySize} onChange={event => { setPartySize(Math.max(1, Math.min(100, Number(event.target.value) || 1))); setSelectedSlot(null); }} /></label><label className="grid gap-2 text-sm font-semibold">Dining area (optional)<select className="field-polish min-h-10 border px-3" value={diningSection} onChange={event => { setDiningSection(event.target.value); setSelectedSlot(null); }}><option value="">Any area</option>{restaurantSections.map(section => <option key={section} value={section}>{section}</option>)}</select></label></div> : null}
      {preset === "CLINIC" || preset === "SALON" ? <div className="mt-5 grid gap-3 sm:grid-cols-2"><label className="grid gap-2 text-sm font-semibold">Appointment date<Input type="date" min={new Date().toISOString().slice(0, 10)} max={new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10)} value={reservationDate} onChange={event => { setReservationDate(event.target.value); setSelectedSlot(null); }} /></label><label className="grid gap-2 text-sm font-semibold">Professional<select className="field-polish min-h-10 border px-3" value={selectedProfessionalId} onChange={event => { setSelectedProfessionalId(event.target.value); setSelectedSlot(null); }}><option value="">Any available professional</option>{professionals.map(person => <option key={person.id} value={person.id}>{person.name} · {person.specialty}</option>)}</select></label></div> : null}
      <div className="mt-5 grid grid-cols-3 gap-1 text-[10px] font-extrabold uppercase tracking-[.12em] text-muted-foreground">
        <span className="rounded-lg bg-secondary px-2 py-2 text-primary">
          01 Time
        </span>
        <span
          className={`rounded-lg px-2 py-2 ${selectedSlot ? "bg-secondary text-primary" : "bg-muted/65"}`}
        >
          02 Confirm
        </span>
        <span
          className={`rounded-lg px-2 py-2 ${confirmation ? "bg-secondary text-primary" : "bg-muted/65"}`}
        >
          03 Saved
        </span>
      </div>
      <div className="mt-5 max-h-[22rem] space-y-2 overflow-y-auto pr-1">
        {slots.isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, index) => (
              <div
                key={index}
                className="h-16 animate-pulse rounded-xl bg-muted"
              />
            ))}
          </div>
        ) : slots.isError ? (
          <div className="empty-illustration rounded-xl border border-dashed bg-secondary/30 p-5 text-sm leading-6 text-muted-foreground">
            Availability could not be loaded. Check your connection and try again.
            <Button type="button" variant="outline" className="mt-3 w-full" onClick={() => void slots.refetch()}>
              Try again
            </Button>
          </div>
        ) : preset === "RESTAURANT" && !restaurantSetupReady ? (
          <div className="empty-illustration rounded-xl border border-dashed bg-secondary/30 p-5 text-sm leading-6 text-muted-foreground">This restaurant is still setting up reservations. Please check back after it publishes its services, tables, and opening hours.</div>
        ) : (preset === "CLINIC" || preset === "SALON") && !restaurantSetupReady ? (
          <div className="empty-illustration rounded-xl border border-dashed bg-secondary/30 p-5 text-sm leading-6 text-muted-foreground">This clinic or salon is still configuring services, professionals, and opening hours. No appointment times can be booked yet.</div>
        ) : (preset === "CLINIC" || preset === "SALON") && !serviceId ? (
          <div className="empty-illustration rounded-xl border border-dashed bg-secondary/30 p-5 text-sm leading-6 text-muted-foreground">Choose a service above to see available professionals and times.</div>
        ) : displayedSlots.length ? (
          displayedSlots.slice(0, 8).map(({ slot, resource, service }) => (
            <button
              type="button"
              key={slot.id}
              aria-pressed={selectedSlot?.id === slot.id}
              onClick={() =>
                setSelectedSlot({
                  id: slot.id,
                  resourceId: preset === "RESTAURANT" || (preset === "SALON" && !selectedProfessionalId) ? undefined : slot.resourceId,
                  serviceId: slot.serviceId,
                  startsAt: slot.startsAt,
                  endsAt: slot.endsAt,
                })
              }
              className={`w-full rounded-xl border p-3.5 text-left transition-all duration-150 ${selectedSlot?.id === slot.id ? "border-primary bg-primary/8 shadow-sm ring-2 ring-primary/15" : "bg-card hover:-translate-y-px hover:border-primary/30 hover:shadow-sm"}`}
            >
              <span className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-sm font-bold">
                  {new Date(slot.startsAt).toLocaleString([], {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </span>
                <span className="text-xs font-semibold text-muted-foreground">
                  {preset === "RESTAURANT" ? "Reservation available" : preset === "CLINIC" ? `${resource.name}${resource.specialty ? ` · ${resource.specialty}` : ""}` : resource.name}
                  {service ? ` · ${service.name}` : ""}
                </span>
              </span>
            </button>
          ))
        ) : (
          <div className="empty-illustration rounded-xl border border-dashed bg-secondary/30 p-5 text-sm leading-6 text-muted-foreground">
            {preset === "RESTAURANT" ? "No suitable reservation times are available for this date and party size. Try another date or reduce the number of guests." : "No bookable times are available right now. Try another service or check again later."}
          </div>
        )}
      </div>
      {(preset === "CLINIC" || preset === "SALON") && selectedSlot ? <div className="mt-4 rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm"><p className="font-bold">Review your appointment</p><p className="mt-2">{selectedSlot.resourceId ? professionals.find(person => person.id === selectedSlot.resourceId)?.name || "Selected professional" : "Any available professional"} · {displayedSlots.find(row => row.slot.id === selectedSlot.id)?.service?.name || (preset === "SALON" ? "Salon service" : "Appointment service")}</p><p className="mt-1 text-muted-foreground">{new Date(selectedSlot.startsAt).toLocaleString([], { dateStyle: "full", timeStyle: "short" })}</p><p className="mt-2 text-xs text-muted-foreground">Booked for {customerIdentity}. The business will receive your account contact details.</p></div> : null}
      {selectedSlot ? (
        <Button
          className="mt-5 w-full"
          loading={book.isPending}
          onClick={() =>
            isAuthenticated
              ? book.mutate({
                  businessId,
                  resourceId: selectedSlot.resourceId,
                  serviceId: serviceId ?? selectedSlot.serviceId ?? undefined,
                  slotId: selectedSlot.id,
                  startsAt: selectedSlot.startsAt,
                  endsAt: selectedSlot.endsAt,
                  partySize: preset === "RESTAURANT" ? partySize : 1,
                  diningSection: preset === "RESTAURANT" ? diningSection || undefined : undefined,
                  notes: preset === "RESTAURANT" ? specialRequests.trim() || undefined : undefined,
                })
              : startLogin()
          }
        >
          {!book.isPending && <CheckCircle2 className="h-4 w-4" />}
          {book.isPending
            ? "Confirming booking…"
            : isAuthenticated
              ? preset === "RESTAURANT" ? "Confirm reservation" : preset === "CUSTOM" ? "Confirm booking" : "Confirm appointment"
              : preset === "RESTAURANT" ? "Sign in to reserve" : preset === "CUSTOM" ? "Sign in to book" : "Sign in to book"}
        </Button>
      ) : (
        <p className="mt-4 text-xs font-semibold text-muted-foreground">
          Choose a time to continue to confirmation.
        </p>
      )}
      {preset === "RESTAURANT" && !confirmation ? <label className="mt-4 grid gap-2 text-sm font-semibold">Special requests (optional)<Textarea maxLength={800} value={specialRequests} onChange={event => setSpecialRequests(event.target.value)} placeholder="Allergies, accessibility, or seating notes" /></label> : null}
    </section>
  );
}

function QueueJoinConfirmation({
  snapshot,
  onBack,
}: {
  snapshot: QueueSnapshot;
  onBack: () => void;
}) {
  return (
    <section className="surface-card rounded-[1.55rem] border-primary/25 p-5 sm:p-6" aria-live="polite">
      <span className="signal-orb h-11 w-11">
        <CheckCircle2 className="h-5 w-5" />
      </span>
      <p className="section-kicker mt-4">Queue entry saved</p>
      <h2 className="display-font mt-2 text-2xl font-bold tracking-[-.04em]">
        You’re in the live queue.
      </h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border bg-secondary/50 p-4">
          <p className="text-xs font-bold uppercase tracking-[.12em] text-muted-foreground">Position</p>
          <p className="mt-1 text-2xl font-bold">{snapshot.position === null ? "Updating" : `#${snapshot.position}`}</p>
        </div>
        <div className="rounded-xl border bg-secondary/50 p-4">
          <p className="text-xs font-bold uppercase tracking-[.12em] text-muted-foreground">Estimated wait</p>
          <p className="mt-1 font-semibold">{snapshot.estimatedWait.message}</p>
        </div>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        Current status: <span className="font-semibold capitalize text-foreground">{snapshot.status.replace("_", " ")}</span>
      </p>
      <div className="mt-5 grid gap-2 sm:grid-cols-2">
        <Button asChild>
          <Link href="/live-queue">Track my queue</Link>
        </Button>
        <Button type="button" variant="outline" onClick={onBack}>Back to options</Button>
      </div>
    </section>
  );
}

export function QueueJoinPanel({
  isAuthenticated,
  join,
  businessId,
  preset = "CUSTOM",
  serviceId,
  resourceId,
  serviceName,
  intakeFields,
  schedules,
  timeZone,
}: {
  isAuthenticated: boolean;
  join: ReturnType<typeof trpc.queue.join.useMutation>;
  businessId: string;
  preset?: BusinessPresetId;
  serviceId?: string;
  resourceId?: string;
  serviceName?: string;
  intakeFields?: ServiceIntakeField[];
  schedules: Array<{
    dayOfWeek: number;
    opensAt: string;
    closesAt: string;
    isOpen: string;
  }>;
  timeZone: string;
}) {
  const [responses, setResponses] = useState<Record<string, string | boolean>>({});
  const [walkInPartySize, setWalkInPartySize] = useState(1);
  useEffect(() => setResponses({}), [serviceId]);
  const serviceReady = !serviceId || Boolean(resourceId);
  const queueClosed =
    join.error?.message.toLowerCase().includes("closed") ?? false;
  const nextOperatingWindow = queueClosed
    ? getNextOperatingWindow(schedules, new Date(), timeZone)
    : null;
  return (
    <form className="surface-card rounded-[1.55rem] p-5" onSubmit={event => { event.preventDefault(); if (!isAuthenticated) return startLogin(); join.mutate({ businessId, serviceId, resourceId, partySize: preset === "RESTAURANT" ? walkInPartySize : 1, intakeResponses: responses }); }}>
      <div className="flex items-center gap-3">
        <span className="signal-orb h-10 w-10 shrink-0">
          <Radio className="h-4 w-4" />
        </span>
        <div>
          <p className="font-bold">{preset === "RESTAURANT" ? "Joining us without a reservation?" : preset === "CLINIC" ? "Arriving without an appointment?" : preset === "SALON" ? "Need a walk-in appointment?" : "Need to be seen sooner?"}</p>
          <p className="text-sm text-muted-foreground">
            {preset === "RESTAURANT" ? "Join the walk-in queue" : preset === "CUSTOM" ? "Join the live queue" : "Join the appointment queue"}
          </p>
        </div>
      </div>
      <p className="mt-4 text-sm leading-6 text-muted-foreground">
        Your wait estimate is derived from active services, resources, queue
        order, and recorded service history when it exists.
      </p>
      {queueClosed && nextOperatingWindow ? (
        <p className="mt-3 text-xs font-semibold text-muted-foreground">
          Next configured opening:{" "}
          <span className="text-foreground">{nextOperatingWindow}</span>
        </p>
      ) : null}
      {serviceName ? (
        <p className="mt-3 rounded-xl border bg-secondary/50 px-3 py-2 text-xs font-bold text-muted-foreground">
          Selected service:{" "}
          <span className="text-foreground">{serviceName}</span>
        </p>
      ) : null}
      {preset === "RESTAURANT" ? <label className="mt-4 grid max-w-48 gap-2 text-sm font-semibold">Party size<Input aria-label="Walk-in party size" type="number" min="1" max="100" value={walkInPartySize} onChange={event => setWalkInPartySize(Math.max(1, Math.min(100, Number(event.target.value) || 1)))} /></label> : null}
      {intakeFields?.length ? <div className="mt-4 space-y-3 rounded-xl border bg-background/55 p-3">
        <div><p className="text-sm font-bold">Information for this service</p><p className="mt-1 text-xs text-muted-foreground">Only the details requested by this business are needed.</p></div>
        {intakeFields.map(field => <label key={field.id} className="grid gap-1.5 text-sm font-semibold">
          <span>{field.label}{field.required ? " *" : ""}</span>
          {field.type === "textarea" ? <Textarea required={field.required} value={String(responses[field.id] ?? "")} onChange={event => setResponses(current => ({ ...current, [field.id]: event.target.value }))} /> : field.type === "select" ? <select required={field.required} className="field-polish border bg-background px-3 py-2.5 text-sm" value={String(responses[field.id] ?? "")} onChange={event => setResponses(current => ({ ...current, [field.id]: event.target.value }))}><option value="">Choose an option</option>{field.options?.map(option => <option key={option} value={option}>{option}</option>)}</select> : field.type === "checkbox" ? <span className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" required={field.required} checked={Boolean(responses[field.id])} onChange={event => setResponses(current => ({ ...current, [field.id]: event.target.checked }))} />Yes, this applies</span> : <Input required={field.required} type={field.type === "phone" ? "tel" : field.type === "number" ? "number" : field.type === "email" ? "email" : "text"} value={String(responses[field.id] ?? "")} onChange={event => setResponses(current => ({ ...current, [field.id]: event.target.value }))} />}
        </label>)}
      </div> : null}
      <div className="mt-4 rounded-xl border bg-secondary/50 p-3">
        <LiveFlow compact />
      </div>
      <Button
        type="submit"
        variant="outline"
        className="mt-5 w-full"
        loading={join.isPending}
        disabled={!serviceReady}
      >
        {join.isPending
          ? "Joining queue…"
          : !serviceReady
            ? "No available service resource"
          : isAuthenticated
            ? preset === "RESTAURANT" || preset === "SALON" ? "Join walk-in queue" : preset === "CLINIC" ? "Register walk-in" : "Join the queue"
            : preset === "RESTAURANT" ? "Sign in to join" : preset === "CLINIC" ? "Sign in to register" : "Sign in to join"}
        <ChevronRight className="h-4 w-4" />
      </Button>
    </form>
  );
}

export function getNextOperatingWindow(
  schedules: Array<{
    dayOfWeek: number;
    opensAt: string;
    closesAt: string;
    isOpen: string;
  }>,
  now = new Date(),
  timeZone = "Asia/Kolkata"
) {
  const openSchedules = schedules.filter(schedule => schedule.isOpen === "yes");
  if (!openSchedules.length) return null;
  const zonedParts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const weekday =
    zonedParts.find(part => part.type === "weekday")?.value ?? "Sun";
  const dayOfWeek = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[
    weekday as "Sun" | "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat"
  ];
  const currentMinutes =
    Number(zonedParts.find(part => part.type === "hour")?.value ?? 0) * 60 +
    Number(zonedParts.find(part => part.type === "minute")?.value ?? 0);
  const toMinutes = (value: string) => {
    const [hours, minutes] = value.split(":").map(Number);
    return hours * 60 + minutes;
  };
  const dayNames = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];
  for (let offset = 0; offset <= 7; offset += 1) {
    const candidateDay = (dayOfWeek + offset) % 7;
    const candidates = openSchedules
      .filter(schedule => schedule.dayOfWeek === candidateDay)
      .sort((a, b) => a.opensAt.localeCompare(b.opensAt));
    const next = candidates.find(
      schedule => offset > 0 || toMinutes(schedule.opensAt) > currentMinutes
    );
    if (next)
      return `${dayNames[candidateDay]} ${next.opensAt}–${next.closesAt}`;
  }
  return null;
}
