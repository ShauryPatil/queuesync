import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ServiceIntakeField, ServiceIntakeFieldType } from "../../../shared/types";

const fieldTypes: Array<{ value: ServiceIntakeFieldType; label: string }> = [
  { value: "text", label: "Short text" },
  { value: "phone", label: "Phone number" },
  { value: "email", label: "Email" },
  { value: "number", label: "Number" },
  { value: "textarea", label: "Long text" },
  { value: "select", label: "Choose from options" },
  { value: "checkbox", label: "Yes or no" },
];

export function ServiceIntakeEditor({ fields, onChange }: { fields: ServiceIntakeField[]; onChange: (fields: ServiceIntakeField[]) => void }) {
  const update = (index: number, changes: Partial<ServiceIntakeField>) => onChange(fields.map((field, current) => current === index ? { ...field, ...changes } : field));
  const remove = (index: number) => onChange(fields.filter((_, current) => current !== index));
  const add = () => {
    const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `field-${Date.now()}`;
    onChange([...fields, { id, label: "", type: "text", required: true }]);
  };

  return <section className="rounded-xl border bg-background/60 p-3" aria-label="Required customer information">
    <div className="flex items-center justify-between gap-3">
      <div><p className="text-sm font-bold">Customer information</p><p className="text-xs text-muted-foreground">Ask only for details this service needs.</p></div>
      <Button type="button" size="sm" variant="outline" disabled={fields.length >= 12} onClick={add}><Plus className="h-4 w-4" />Add field</Button>
    </div>
    {fields.length ? <div className="mt-3 space-y-3">{fields.map((field, index) => <div key={field.id} className="rounded-lg border p-3">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(9rem,.75fr)]">
        <Input aria-label={`Field ${index + 1} label`} required value={field.label} maxLength={100} onChange={event => update(index, { label: event.target.value })} placeholder="e.g. Number of players" />
        <select aria-label={`Field ${index + 1} type`} className="field-polish border bg-background px-2.5 py-2 text-sm" value={field.type} onChange={event => { const type = event.target.value as ServiceIntakeFieldType; update(index, { type, options: type === "select" ? field.options ?? [] : undefined }); }}>
          {fieldTypes.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
      {field.type === "select" ? <Input aria-label={`Field ${index + 1} options`} className="mt-2" value={field.options?.join(", ") ?? ""} onChange={event => update(index, { options: event.target.value.split(",").map(value => value.trim()).filter(Boolean).slice(0, 20) })} placeholder="Options separated by commas" /> : null}
      <div className="mt-2 flex items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={field.required} onChange={event => update(index, { required: event.target.checked })} />Required</label>
        <Button type="button" size="icon" variant="ghost" aria-label={`Remove field ${index + 1}`} onClick={() => remove(index)}><Trash2 className="h-4 w-4" /></Button>
      </div>
    </div>)}</div> : <p className="mt-3 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">No additional information requested for this service.</p>}
  </section>;
}
