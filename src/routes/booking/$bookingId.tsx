import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";

import { BookingTicket } from "@/components/BookingTicket";
import { Button } from "@/components/ui/button";
import { lookupBooking } from "@/lib/booking.functions";
import { eventsQuery } from "@/lib/events-query";

export const Route = createFileRoute("/booking/$bookingId")({
  head: () => ({
    meta: [
      { title: "Your booking — Seatline" },
      { name: "description", content: "View or cancel your Seatline workshop booking." },
      { property: "og:title", content: "Your booking — Seatline" },
      { property: "og:description", content: "View or cancel your Seatline workshop booking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: BookingPage,
});

function BookingPage() {
  const { bookingId } = Route.useParams();
  const queryClient = useQueryClient();
  const lookup = useServerFn(lookupBooking);
  // undefined: link not read yet; null: the link carries no private token.
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    setToken(window.location.hash.slice(1) || null);
  }, []);

  const events = useQuery(eventsQuery);
  const queryKey = ["booking", bookingId];
  const booking = useQuery({
    queryKey,
    queryFn: () => lookup({ data: { bookingId, token: token ?? "" } }),
    enabled: Boolean(token),
    retry: false,
  });

  const found = booking.data?.ok ? booking.data.booking : null;
  const missing = token === null || booking.isError || booking.data?.ok === false;

  return (
    <div className="min-h-screen">
      <header className="border-b border-foreground">
        <div className="mx-auto flex max-w-6xl items-end justify-between gap-8 px-5 py-6">
          <Link to="/" className="font-display text-3xl font-bold tracking-tight">
            Seatline<span className="text-signal">.</span>
          </Link>
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
            Your booking
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-xl px-5 py-12">
        {found ? (
          <BookingTicket
            booking={found}
            eventTitle={events.data?.find((e) => e.id === found.event_id)?.title ?? "Workshop"}
            onChange={(next) =>
              queryClient.setQueryData(queryKey, { ok: true, booking: next, replayed: false })
            }
            extra={
              <Button variant="ghost" asChild>
                <Link to="/">All workshops</Link>
              </Button>
            }
          />
        ) : missing ? (
          <div className="space-y-4">
            <h1 className="font-display text-3xl font-bold">We couldn't find that booking.</h1>
            <p className="text-muted-foreground">
              Open the full private link you copied after booking — a shortened or retyped link
              won't work.
            </p>
            <Button asChild>
              <Link to="/">See workshops</Link>
            </Button>
          </div>
        ) : (
          <p className="font-mono text-sm text-muted-foreground">Loading your booking…</p>
        )}
      </main>
    </div>
  );
}
