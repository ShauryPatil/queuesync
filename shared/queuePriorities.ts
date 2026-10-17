import type { QueuePriorityOption } from "./types";

export const DEFAULT_QUEUE_PRIORITIES: QueuePriorityOption[] = [
  { id: "normal", label: "Normal", weight: 0 },
  { id: "priority", label: "Priority", weight: 10 },
  { id: "high-priority", label: "High priority", weight: 20 },
];

export function resolveQueuePriorities(value: unknown): QueuePriorityOption[] {
  if (!Array.isArray(value)) return DEFAULT_QUEUE_PRIORITIES;
  const options = value.filter((item): item is QueuePriorityOption =>
    Boolean(item) &&
    typeof item === "object" &&
    typeof item.id === "string" &&
    typeof item.label === "string" &&
    typeof item.weight === "number"
  );
  if (!options.length || !options.some(option => option.weight === 0)) return DEFAULT_QUEUE_PRIORITIES;
  return options;
}
