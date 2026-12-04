import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/v1/events/$eventId/")({
  server: {
    handlers: {
      OPTIONS: async () => (await import("@/lib/booking-api.server")).preflight(),
      GET: async ({ params }) =>
        (await import("@/lib/booking-api.server")).getEventResponse(params.eventId),
    },
  },
});
