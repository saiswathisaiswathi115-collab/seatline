import { createFileRoute } from "@tanstack/react-router";

// Open to anyone by design: the database enforces capacity, one booking per email
// per event, and one booking per Idempotency-Key.
export const Route = createFileRoute("/api/public/v1/events/$eventId/bookings")({
  server: {
    handlers: {
      OPTIONS: async () => (await import("@/lib/booking-api.server")).preflight(),
      POST: async ({ request, params }) =>
        (await import("@/lib/booking-api.server")).createBookingResponse(request, params.eventId),
    },
  },
});
