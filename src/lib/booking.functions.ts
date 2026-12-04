import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  bookingInputSchema,
  describeRefusal,
  idempotencyKeySchema,
  uuidSchema,
  type Booking,
} from "./booking-schema";
import { bookSeats, cancelBooking, getBooking, listEvents } from "./booking.server";

type BookingOutcome =
  | { ok: true; booking: Booking; replayed: boolean }
  | { ok: false; code: string; message: string };

export const getEvents = createServerFn({ method: "GET" }).handler(() => listEvents());

export const createBooking = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    bookingInputSchema.extend({ eventId: uuidSchema, idempotencyKey: idempotencyKeySchema }).parse(d),
  )
  .handler(async ({ data }): Promise<BookingOutcome> => {
    const { eventId, idempotencyKey, ...input } = data;
    const result = await bookSeats(eventId, input, idempotencyKey);
    if (result.ok) return { ok: true, booking: result.booking, replayed: result.replayed === true };
    const { code, message } = describeRefusal(result);
    return { ok: false, code, message };
  });

export const cancelMyBooking = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ bookingId: uuidSchema, token: z.string().min(16).max(200) }).parse(d),
  )
  .handler(async ({ data }): Promise<BookingOutcome> => {
    const result = await cancelBooking(data.bookingId, data.token);
    if (result.ok) return { ok: true, booking: result.booking, replayed: false };
    const { code, message } = describeRefusal(result);
    return { ok: false, code, message };
  });

export const lookupBooking = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ bookingId: uuidSchema, token: z.string().min(16).max(200) }).parse(d),
  )
  .handler(async ({ data }): Promise<BookingOutcome> => {
    const result = await getBooking(data.bookingId, data.token);
    if (result.ok) return { ok: true, booking: result.booking, replayed: false };
    const { code, message } = describeRefusal(result);
    return { ok: false, code, message };
  });
