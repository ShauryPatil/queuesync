import { lazy, Suspense, useEffect, useState } from "react";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { CustomerExperienceSurface } from "./components/ExperienceSurface";
import CustomerLayout from "./components/CustomerLayout";

const Home = lazy(() => import("./pages/Home"));
const CustomerExplore = lazy(() => import("./pages/CustomerExplore"));
const NotFound = lazy(() => import("./pages/NotFound"));
const BusinessDetails = lazy(() => import("./pages/BusinessDetails"));
const LiveQueue = lazy(() => import("./pages/LiveQueue"));
const MyBookings = lazy(() => import("./pages/CustomerAccount").then(module => ({ default: module.MyBookings })));
const Notifications = lazy(() => import("./pages/CustomerAccount").then(module => ({ default: module.Notifications })));
const ProfileSettings = lazy(() => import("./pages/CustomerAccount").then(module => ({ default: module.ProfileSettings })));
const MerchantWorkspace = lazy(() => import("./pages/MerchantWorkspace"));
const MerchantServices = lazy(() => import("./pages/MerchantServices"));
const SignIn = lazy(() => import("./pages/SignIn"));

const prefetchedRoutes = new Set<string>();
const routePreloaders: { key: string; matches: (path: string) => boolean; preload: () => Promise<unknown> }[] = [
  { key: "home", matches: path => path === "/", preload: () => import("./pages/Home") },
  { key: "explore", matches: path => path === "/explore", preload: () => import("./pages/CustomerExplore") },
  { key: "business", matches: path => /^\/business\/[^/]+\/?$/.test(path), preload: () => import("./pages/BusinessDetails") },
  { key: "queue", matches: path => path === "/live-queue", preload: () => import("./pages/LiveQueue") },
  { key: "account", matches: path => ["/my-bookings", "/notifications", "/profile", "/settings"].includes(path), preload: () => import("./pages/CustomerAccount") },
  { key: "services", matches: path => path === "/merchant/services", preload: () => import("./pages/MerchantServices") },
  { key: "merchant", matches: path => path === "/merchant", preload: () => import("./pages/MerchantWorkspace") },
  { key: "signin", matches: path => path === "/sign-in", preload: () => import("./pages/SignIn") },
];

function prefetchLinkedRoute(event: Event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const anchor = target.closest<HTMLAnchorElement>("a[href]");
  if (!anchor) return;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return;
  const route = routePreloaders.find(candidate => candidate.matches(url.pathname));
  if (!route || prefetchedRoutes.has(route.key)) return;
  prefetchedRoutes.add(route.key);
  void route.preload().catch(() => prefetchedRoutes.delete(route.key));
}

function CustomerHome() { return <CustomerLayout landing><Home /></CustomerLayout>; }
function CustomerExplorePage() { return <CustomerLayout><CustomerExplore /></CustomerLayout>; }
function CustomerBusinessDetails() { return <CustomerLayout><BusinessDetails /></CustomerLayout>; }
function CustomerLiveQueue() { return <CustomerLayout><LiveQueue /></CustomerLayout>; }
function CustomerBookings() { return <CustomerLayout><CustomerExperienceSurface page="account"><MyBookings /></CustomerExperienceSurface></CustomerLayout>; }
function CustomerNotifications() { return <CustomerLayout><CustomerExperienceSurface page="account"><Notifications /></CustomerExperienceSurface></CustomerLayout>; }
function CustomerProfile() { return <CustomerLayout><CustomerExperienceSurface page="account"><ProfileSettings /></CustomerExperienceSurface></CustomerLayout>; }
function CustomerNotFound() { return <CustomerLayout><NotFound /></CustomerLayout>; }

function Router() {
  useEffect(() => {
    document.addEventListener("pointerover", prefetchLinkedRoute, { passive: true });
    document.addEventListener("focusin", prefetchLinkedRoute);
    return () => {
      document.removeEventListener("pointerover", prefetchLinkedRoute);
      document.removeEventListener("focusin", prefetchLinkedRoute);
    };
  }, []);
  return <Suspense fallback={<div className="grid min-h-screen place-items-center bg-background text-sm font-semibold text-muted-foreground" role="status" aria-live="polite">Loading QueueSync…</div>}><Switch><Route path="/sign-in" component={SignIn} /><Route path="/" component={CustomerHome} /><Route path="/explore" component={CustomerExplorePage} /><Route path="/business/:businessId" component={CustomerBusinessDetails} /><Route path="/live-queue" component={CustomerLiveQueue} /><Route path="/my-bookings" component={CustomerBookings} /><Route path="/notifications" component={CustomerNotifications} /><Route path="/profile" component={CustomerProfile} /><Route path="/settings" component={CustomerProfile} /><Route path="/merchant/services" component={MerchantServices} /><Route path="/merchant" component={MerchantWorkspace} /><Route path="/404" component={CustomerNotFound} /><Route component={CustomerNotFound} /></Switch></Suspense>;
}

export default function App() {
  const [toastPosition, setToastPosition] = useState<"top-right" | "bottom-center">(() =>
    typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches
      ? "bottom-center"
      : "top-right"
  );
  useEffect(() => {
    const media = window.matchMedia("(max-width: 639px)");
    const updatePosition = () => setToastPosition(media.matches ? "bottom-center" : "top-right");
    updatePosition();
    media.addEventListener("change", updatePosition);
    return () => media.removeEventListener("change", updatePosition);
  }, []);
  return <ErrorBoundary><ThemeProvider><TooltipProvider><Toaster richColors position={toastPosition} /><Router /></TooltipProvider></ThemeProvider></ErrorBoundary>;
}
