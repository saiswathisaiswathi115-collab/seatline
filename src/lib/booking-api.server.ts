import {
  bookingInputSchema,
  describeRefusal,
  idempotencyKeySchema,
  uuidSchema,
  type RpcResult,
} from "./booking-schema";
import { bookSeats, cancelBooking, getBooking, getEvent, listEvents } from "./booking.server";

// HTTP layer of the public booking API: validate, call the database, map to a response.

const BASE_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Idempotency-Key",
  "Access-Control-Expose-Headers": "Idempotency-Replayed",
  "Cache-Control": "no-store",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...BASE_HEADERS, ...extra } });
}

function fail(status: number, code: string, message: string) {
  return json({ error: { code, message } }, status);
}

function refuse(result: Extract<RpcResult, { ok: false }>) {
  const { status, code, message } = describeRefusal(result);
  return fail(status, code, message);
}

async function guarded(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    console.error("[booking-api]", error);
    return fail(500, "internal_error", "Something went wrong. It is safe to retry with the same Idempotency-Key.");
  }
}

function bearerToken(request: Request): string | null {
  const match = /^Bearer\s+(\S{16,200})$/.exec(request.headers.get("authorization") ?? "");
  return match?.[1] ?? null;
}

export function preflight() {
  return new Response(null, { status: 204, headers: BASE_HEADERS });
}

export function listEventsResponse() {
  return guarded(async () => json({ events: await listEvents() }));
}

export function getEventResponse(eventId: string) {
  return guarded(async () => {
    if (!uuidSchema.safeParse(eventId).success) {
      return fail(404, "event_not_found", "No event with that id.");
    }
    const event = await getEvent(eventId);
    return event ? json({ event }) : fail(404, "event_not_found", "No event with that id.");
  });
}

export function createBookingResponse(request: Request, eventId: string) {
  return guarded(async () => {
    if (!uuidSchema.safeParse(eventId).success) {
      return fail(404, "event_not_found", "No event with that id.");
    }
    const key = idempotencyKeySchema.safeParse(request.headers.get("idempotency-key") ?? "");
    if (!key.success) {
      return fail(
        400,
        "invalid_idempotency_key",
        "Send an Idempotency-Key header: 8-128 characters of letters, digits, '-', '_', '.', ':'. Reuse the same key when retrying.",
      );
    }
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, "invalid_json", "The request body must be JSON.");
    }
    const input = bookingInputSchema.safeParse(raw);
    if (!input.success) {
      return fail(
        422,
        "invalid_request",
        "Body must be { name: string, email: valid email, seats: whole number of 1 or more }.",
      );
    }
    const result = await bookSeats(eventId, input.data, key.data);
    if (!result.ok) return refuse(result);
    const replayed = result.replayed === true;
    // A retry gets the same 201 and the same booking as the first attempt.
    return json({ booking: result.booking, replayed }, 201, {
      "Idempotency-Replayed": String(replayed),
    });
  });
}

function withBooking(
  request: Request,
  bookingId: string,
  action: (id: string, token: string) => Promise<RpcResult>,
) {
  return guarded(async () => {
    const token = bearerToken(request);
    if (!token) {
      return fail(401, "missing_token", "Send the booking's manage_token as 'Authorization: Bearer <token>'.");
    }
    if (!uuidSchema.safeParse(bookingId).success) {
      return fail(404, "booking_not_found", "No booking matches that id and token.");
    }
    const result = await action(bookingId, token);
    return result.ok ? json({ booking: result.booking }) : refuse(result);
  });
}

export function getBookingResponse(request: Request, bookingId: string) {
  return withBooking(request, bookingId, getBooking);
}

export function cancelBookingResponse(request: Request, bookingId: string) {
  return withBooking(request, bookingId, cancelBooking);
}
