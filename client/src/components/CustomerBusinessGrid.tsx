import { ArrowRight, Building2, MapPin } from "lucide-react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getBusinessPreset } from "@shared/businessPresets";

export type BusinessListItem = {
  business: { id: string; name: string; category: string; preset?: string; area: string | null; address: string | null };
  resourceCount: number;
};

export function CustomerBusinessGrid({
  loading,
  items,
  onReset,
}: {
  loading: boolean;
  items: BusinessListItem[];
  onReset: () => void;
}) {
  if (loading) {
    return <div className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Loading businesses" role="status">
      {Array.from({ length: 3 }).map((_, index) => <div key={index} className="h-56 animate-pulse rounded-[1.35rem] bg-muted" />)}
    </div>;
  }

  if (!items.length) {
    return <div className="empty-illustration mt-7 rounded-[1.45rem] border border-dashed bg-secondary/35 p-8 text-center sm:p-10">
      <span className="signal-orb mx-auto grid h-14 w-14 place-items-center"><Building2 className="h-5 w-5" /></span>
      <p className="mt-5 font-bold">No businesses match this view.</p>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">Try another search or clear the filters to browse all published businesses.</p>
      <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
        <Button variant="outline" onClick={onReset}>Clear search and filters</Button>
        <Button asChild><Link href="/merchant">For Businesses</Link></Button>
      </div>
    </div>;
  }

  return <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
    {items.map(({ business, resourceCount }) => <article key={business.id} className="h-full">
      <Link href={`/business/${business.id}`} className="business-record group block h-full rounded-[1.35rem] p-5 transition-all duration-200 hover:-translate-y-1">
        <div className="flex items-start justify-between gap-3"><span className="signal-orb grid h-11 w-11 place-items-center"><Building2 className="h-4 w-4" /></span><div className="flex flex-wrap justify-end gap-1.5"><Badge variant="secondary">{business.category}</Badge>{getBusinessPreset(business.preset).id !== "CUSTOM" ? <Badge variant="outline">{getBusinessPreset(business.preset).label}</Badge> : null}</div></div>
        <h2 className="mt-7 truncate text-lg font-bold tracking-tight">{business.name}</h2>
        <p className="mt-2 flex min-h-5 items-center gap-1.5 text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />{business.area || business.address || "Location details in the business view"}</p>
        <div className="mt-5 grid grid-cols-2 gap-3 border-y py-4 text-xs"><div><p className="font-extrabold tracking-[.11em] text-muted-foreground">RESOURCES</p><p className="mt-1 text-sm font-bold text-foreground">{resourceCount}</p></div><div><p className="font-extrabold tracking-[.11em] text-muted-foreground">NEXT STEP</p><p className="mt-1 text-sm font-bold text-foreground">See options</p></div></div>
        <span className="mt-5 flex items-center justify-between text-sm font-bold text-primary">View business <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span>
      </Link>
    </article>)}
  </div>;
}
