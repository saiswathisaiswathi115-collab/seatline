import { createFileRoute } from "@tanstack/react-router";

// Both handlers require the booking's private manage_token as a bearer token.
export const Route = createFileRoute("/api/public/v1/bookings/$bookingId")({
  server: {
    handlers: {
      OPTIONS: async () => (await import("@/lib/booking-api.server")).preflight(),
      GET: async ({ request, params }) =>
        (await import("@/lib/booking-api.server")).getBookingResponse(request, params.bookingId),
      DELETE: async ({ request, params }) =>
        (await import("@/lib/booking-api.server")).cancelBookingResponse(request, params.bookingId),
    },
  },
});
