import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/v1/events/")({
  server: {
    handlers: {
      OPTIONS: async () => (await import("@/lib/booking-api.server")).preflight(),
      GET: async () => (await import("@/lib/booking-api.server")).listEventsResponse(),
    },
  },
});
