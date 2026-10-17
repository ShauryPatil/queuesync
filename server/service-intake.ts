import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { ServiceIntakeField } from "../shared/types";

export function validateIntakeResponses(fields: ServiceIntakeField[], responses: Record<string, string | boolean>) {
  const fieldById = new Map(fields.map(field => [field.id, field]));
  for (const key of Object.keys(responses)) {
    if (!fieldById.has(key)) throw new TRPCError({ code: "BAD_REQUEST", message: "The submitted service information includes an unknown field. Refresh and try again." });
  }
  for (const field of fields) {
    const value = responses[field.id];
    if (value === undefined || (typeof value === "string" && !value.trim()) || (field.type === "checkbox" && value === false)) {
      if (field.required) throw new TRPCError({ code: "BAD_REQUEST", message: `${field.label} is required.` });
      continue;
    }
    if (field.type === "checkbox") {
      if (typeof value !== "boolean") throw new TRPCError({ code: "BAD_REQUEST", message: `${field.label} must be checked or unchecked.` });
    } else if (typeof value !== "string") {
      throw new TRPCError({ code: "BAD_REQUEST", message: `${field.label} must be text.` });
    } else if (field.type === "select" && !field.options?.includes(value)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `Choose a valid option for ${field.label}.` });
    } else if (field.type === "number" && !Number.isFinite(Number(value))) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `Enter a valid number for ${field.label}.` });
    } else if (field.type === "email" && value && !z.string().email().safeParse(value).success) {
      throw new TRPCError({ code: "BAD_REQUEST", message: `Enter a valid email for ${field.label}.` });
    }
  }
  return responses;
}
