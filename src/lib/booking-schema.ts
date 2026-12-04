import { z } from "zod";

// Client-safe request and response shapes for the booking API.

export const bookingInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  seats: z.number().int().min(1).max(50),
});
export type BookingInput = z.infer<typeof bookingInputSchema>;

// Client-chosen retry key: the same key always maps to the same booking.
export const idempotencyKeySchema = z.string().regex(/^[A-Za-z0-9_.:-]{8,128}$/);

export const uuidSchema = z.string().uuid();

export const bookingSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  name: z.string(),
  email: z.string(),
  seat_count: z.number(),
  seats: z.array(z.number()),
  status: z.enum(["confirmed", "cancelled"]),
  manage_token: z.string(),
  created_at: z.string(),
  cancelled_at: z.string().nullable(),
});
export type Booking = z.infer<typeof bookingSchema>;

export const rpcResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    replayed: z.boolean().optional(),
    booking: bookingSchema,
  }),
  z.object({
    ok: z.literal(false),
    code: z.string(),
    seats_remaining: z.number().optional(),
    max_seats_per_booking: z.number().optional(),
  }),
]);
export type RpcResult = z.infer<typeof rpcResultSchema>;

export type EventSummary = {
  id: string;
  slug: string;
  title: string;
  description: string;
  location: string;
  starts_at: string;
  capacity: number;
  seats_remaining: number;
  max_seats_per_booking: number;
  booking_open: boolean;
};

export type ApiError = { status: number; code: string; message: string };

type Refusal = Extract<RpcResult, { ok: false }>;

// Maps a refusal from the database to the HTTP status and message callers see.
export function describeRefusal(refusal: Refusal): ApiError {
  switch (refusal.code) {
    case "event_not_found":
      return { status: 404, code: refusal.code, message: "No event with that id." };
    case "booking_not_found":
      return { status: 404, code: refusal.code, message: "No booking matches that id and token." };
    case "sold_out":
      return { status: 409, code: refusal.code, message: "This event is sold out." };
    case "not_enough_seats":
      return {
        status: 409,
        code: refusal.code,
        message: `Only ${refusal.seats_remaining ?? 0} seat(s) are left.`,
      };
    case "already_booked":
      return {
        status: 409,
        code: refusal.code,
        message: "This email already has a booking for this event.",
      };
    case "booking_closed":
      return { status: 409, code: refusal.code, message: "Booking has closed for this event." };
    case "invalid_seat_count":
      return {
        status: 422,
        code: refusal.code,
        message: `A booking can take 1 to ${refusal.max_seats_per_booking ?? 1} seat(s) for this event.`,
      };
    case "idempotency_key_reused":
      return {
        status: 422,
        code: refusal.code,
        message: "This Idempotency-Key was already used for a different booking request.",
      };
    default:
      return { status: 500, code: "internal_error", message: "Something went wrong." };
  }
}
