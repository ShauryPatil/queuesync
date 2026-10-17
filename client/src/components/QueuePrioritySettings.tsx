import { useEffect, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { DEFAULT_QUEUE_PRIORITIES } from "../../../shared/queuePriorities";
import type { QueuePriorityOption } from "../../../shared/types";
import { toast } from "sonner";

export function QueuePrioritySettings({ businessId }: { businessId: string }) {
  const options = trpc.queue.priorityOptions.useQuery({ businessId });
  const utils = trpc.useUtils();
  const [levels, setLevels] = useState<QueuePriorityOption[]>(DEFAULT_QUEUE_PRIORITIES);
  const [newLabel, setNewLabel] = useState("");
  useEffect(() => { if (options.data) setLevels(options.data); }, [options.data]);
  const save = trpc.queue.configurePriorities.useMutation({
    onSuccess: saved => { setLevels(saved); toast.success("Queue priority rules saved."); void utils.queue.priorityOptions.invalidate({ businessId }); },
    onError: error => toast.error(error.message),
  });
  const add = () => {
    const label = newLabel.trim();
    if (!label || levels.length >= 8) return;
    const id = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || `level-${Date.now()}`;
    if (levels.some(level => level.id === id || level.label.toLowerCase() === label.toLowerCase())) { toast.error("Use a different priority name."); return; }
    const weight = Math.max(0, ...levels.map(level => level.weight)) + 10;
    if (weight > 100) { toast.error("Priority weight must be 100 or lower."); return; }
    setLevels(current => [...current, { id, label, weight }]);
    setNewLabel("");
  };

  return <section className="surface-card rounded-[1.35rem] p-4 sm:p-5">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-bold">Queue priority rules</p><p className="mt-1 text-sm text-muted-foreground">Higher weights move eligible customers earlier. Every change is recorded in business history.</p></div><Button size="sm" loading={save.isPending} onClick={() => save.mutate({ businessId, priorities: levels })}><Save className="h-4 w-4" />Save rules</Button></div>
    <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{levels.map((level, index) => <div key={level.id} className="flex items-center gap-2 rounded-lg border bg-background/60 p-2"><Input aria-label={`Priority level ${index + 1} name`} value={level.label} maxLength={40} onChange={event => setLevels(current => current.map((item, currentIndex) => currentIndex === index ? { ...item, label: event.target.value } : item))} /><Input aria-label={`Priority level ${index + 1} weight`} type="number" min={0} max={100} className="w-20" value={level.weight} onChange={event => setLevels(current => current.map((item, currentIndex) => currentIndex === index ? { ...item, weight: Number(event.target.value) } : item))} />{level.weight === 0 ? <span className="px-2 text-xs font-bold text-muted-foreground">Normal</span> : <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${level.label}`} onClick={() => setLevels(current => current.filter(item => item.id !== level.id))}><Trash2 className="h-4 w-4" /></Button>}</div>)}</div>
    <div className="mt-3 flex gap-2"><Input aria-label="New priority level name" value={newLabel} maxLength={40} onChange={event => setNewLabel(event.target.value)} placeholder="Add a level, e.g. Emergency" onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); add(); } }} /><Button type="button" variant="outline" disabled={!newLabel.trim() || levels.length >= 8} onClick={add}><Plus className="h-4 w-4" />Add level</Button></div>
    <p className="mt-2 text-xs text-muted-foreground">Keep one level at weight 0. Weights must be unique; use a reason when changing a customer’s priority.</p>
  </section>;
}
