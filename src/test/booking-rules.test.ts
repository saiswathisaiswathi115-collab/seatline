import { describe, expect, it } from "vitest";

import { bookingInputSchema, describeRefusal, idempotencyKeySchema } from "@/lib/booking-schema";

describe("booking request rules", () => {
  it("rejects a booking request without a usable retry key", () => {
    expect(idempotencyKeySchema.safeParse("").success).toBe(false);
    expect(idempotencyKeySchema.safeParse("short").success).toBe(false);
    expect(idempotencyKeySchema.safeParse("3f0c9a52-7d1e-4b8a-9c11-2a6d5e4f7b90").success).toBe(true);
  });

  it("only accepts whole seats, at least one", () => {
    const base = { name: "Asha", email: "asha@example.com" };
    expect(bookingInputSchema.safeParse({ ...base, seats: 0 }).success).toBe(false);
    expect(bookingInputSchema.safeParse({ ...base, seats: 1.5 }).success).toBe(false);
    expect(bookingInputSchema.safeParse({ ...base, seats: 2 }).success).toBe(true);
  });

  it("treats differently-cased emails as the same person", () => {
    const parsed = bookingInputSchema.parse({ name: "Asha", email: " Asha@Example.COM ", seats: 1 });
    expect(parsed.email).toBe("asha@example.com");
  });

  it("reports a full event as a 409 conflict, never a success", () => {
    expect(describeRefusal({ ok: false, code: "sold_out", seats_remaining: 0 }).status).toBe(409);
    expect(describeRefusal({ ok: false, code: "not_enough_seats", seats_remaining: 1 }).status).toBe(409);
  });

  it("refuses a retry key that is reused for a different request", () => {
    expect(describeRefusal({ ok: false, code: "idempotency_key_reused" }).status).toBe(422);
  });
});
