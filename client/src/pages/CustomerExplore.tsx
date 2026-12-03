import { useMemo, useState } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { Clock3, LoaderCircle, Search, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CustomerBusinessGrid } from "@/components/CustomerBusinessGrid";
import { trpc } from "@/lib/trpc";
import { getBusinessPreset } from "@shared/businessPresets";

type BusinessSort = "name-asc" | "name-desc" | "category";

export default function CustomerExplore() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [openNow, setOpenNow] = useState(false);
  const [sort, setSort] = useState<BusinessSort>("name-asc");

  const filters = useMemo(() => ({
    availableOnly,
    openNow,
  }), [availableOnly, openNow]);

  const businesses = trpc.businesses.list.useQuery(filters, { placeholderData: keepPreviousData });
  const categories = useMemo(() => Array.from(new Set((businesses.data ?? []).map(item => item.business.category))).sort((a, b) => a.localeCompare(b)), [businesses.data]);
  const matchingBusinesses = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return (businesses.data ?? []).filter(({ business }) => {
      const matchesCategory = !category || business.category === category;
      const searchableText = [business.name, business.category, getBusinessPreset(business.preset).label, business.area, business.address].filter(Boolean).join(" ").toLocaleLowerCase();
      return matchesCategory && (!normalizedQuery || searchableText.includes(normalizedQuery));
    });
  }, [businesses.data, category, query]);
  const sortedBusinesses = useMemo(() => {
    const result = [...matchingBusinesses];
    result.sort((a, b) => {
      if (sort === "category") return a.business.category.localeCompare(b.business.category) || a.business.name.localeCompare(b.business.name);
      const byName = a.business.name.localeCompare(b.business.name);
      return sort === "name-desc" ? -byName : byName;
    });
    return result;
  }, [matchingBusinesses, sort]);

  const resetFilters = () => {
    setQuery("");
    setCategory("");
    setAvailableOnly(false);
    setOpenNow(false);
    setSort("name-asc");
  };

  return <main className="brand-canvas customer-explore min-h-[calc(100vh-4.5rem)] overflow-x-clip">
    <section className="container py-10 sm:py-14 lg:py-16">
        <div className="discovery-console rounded-[1.8rem] p-5 sm:p-7 lg:p-9">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <div className="section-kicker">Customer experience</div>
              <h1 className="display-font mt-3 text-[clamp(2.25rem,5vw,3.6rem)] font-bold leading-[1.02] tracking-[-.055em]">Find a service that fits your day.</h1>
              <p className="mt-4 max-w-xl leading-7 text-muted-foreground">Search real businesses, compare their services, and continue to published booking or live queue options.</p>
            </div>
            <label className="field-polish flex w-full items-center gap-2 border bg-background/85 px-3 py-2.5 text-sm text-muted-foreground lg:max-w-md">
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="sr-only">Search businesses</span>
              <Input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Business, category, or area" className="h-8 min-w-0 border-0 bg-transparent p-0 shadow-none focus-visible:ring-0" />
            </label>
          </div>

          <div className="mt-6 flex flex-col gap-4 border-t border-border/70 pt-5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2" aria-label="Business filters">
              <Button size="sm" variant={category === "" ? "default" : "outline"} aria-pressed={category === ""} onClick={() => setCategory("")}>All businesses</Button>
              {categories.map(item => <Button key={item} size="sm" variant={category === item ? "default" : "outline"} aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</Button>)}
              <Button size="sm" variant={availableOnly ? "default" : "outline"} aria-pressed={availableOnly} onClick={() => setAvailableOnly(value => !value)}><SlidersHorizontal className="mr-1 h-3.5 w-3.5" />Available now</Button>
              <Button size="sm" variant={openNow ? "default" : "outline"} aria-pressed={openNow} onClick={() => setOpenNow(value => !value)}><Clock3 className="mr-1 h-3.5 w-3.5" />Open now</Button>
            </div>
            <label className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
              <span>Sort by</span>
              <select value={sort} onChange={event => setSort(event.target.value as BusinessSort)} className="h-10 rounded-xl border border-input bg-background px-3 font-semibold text-foreground shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring">
                <option value="name-asc">Name (A–Z)</option>
                <option value="name-desc">Name (Z–A)</option>
                <option value="category">Category</option>
              </select>
            </label>
          </div>

          <div className="mt-6 flex min-h-5 items-center justify-between gap-3 text-xs font-semibold text-muted-foreground" aria-live="polite">
            <span>{businesses.isLoading ? "Loading businesses…" : businesses.isFetching && businesses.data ? "Updating availability…" : `${sortedBusinesses.length} ${sortedBusinesses.length === 1 ? "business" : "businesses"}`}</span>
            {businesses.isFetching && <LoaderCircle className="h-4 w-4 animate-spin text-primary" aria-label={businesses.isLoading ? "Loading businesses" : "Updating availability"} />}
          </div>
          {businesses.isError ? <div className="mt-4 rounded-2xl border border-destructive/40 bg-destructive/5 p-6" role="alert"><p className="font-bold">Businesses could not be loaded.</p><p className="mt-2 text-sm text-muted-foreground">Check your connection and try again.</p><Button className="mt-4" variant="outline" onClick={() => void businesses.refetch()}>Try again</Button></div> : <CustomerBusinessGrid loading={businesses.isLoading} items={sortedBusinesses} onReset={resetFilters} />}
        </div>
    </section>
  </main>;
}
