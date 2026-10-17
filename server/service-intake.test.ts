import { describe, expect, it } from "vitest";
import { validateIntakeResponses } from "./service-intake";

const fields = [
  { id: "visit-reason", label: "Reason for visit", type: "select" as const, required: true, options: ["Consultation", "Follow-up"] },
  { id: "contact-email", label: "Contact email", type: "email" as const, required: false },
  { id: "players", label: "Number of players", type: "number" as const, required: true },
  { id: "consent", label: "I agree", type: "checkbox" as const, required: false },
];

describe("service-specific queue intake", () => {
  it("accepts only configured fields and returns the validated answers", () => {
    const answers = { "visit-reason": "Consultation", players: "3", consent: false };
    expect(validateIntakeResponses(fields, answers)).toEqual(answers);
  });

  it("rejects missing required answers and unknown field IDs", () => {
    expect(() => validateIntakeResponses(fields, { "visit-reason": "Follow-up" })).toThrow("Number of players is required.");
    expect(() => validateIntakeResponses(fields, { "visit-reason": "Consultation", players: "2", "other-field": "private data" })).toThrow("unknown field");
  });

  it("rejects invalid select and email values and requires a required checkbox", () => {
    expect(() => validateIntakeResponses(fields, { "visit-reason": "Emergency", players: "2" })).toThrow("valid option");
    expect(() => validateIntakeResponses(fields, { "visit-reason": "Consultation", players: "2", "contact-email": "bad" })).toThrow("valid email");
    expect(() => validateIntakeResponses([{ id: "consent", label: "Consent", type: "checkbox", required: true }], { consent: false })).toThrow("Consent is required.");
  });
});
