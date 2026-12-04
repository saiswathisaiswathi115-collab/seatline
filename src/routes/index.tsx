import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Booking, EventSummary } from "@/lib/booking-schema";
import { BookingTicket } from "@/components/BookingTicket";
import { createBooking } from "@/lib/booking.functions";
import { eventsQuery } from "@/lib/events-query";

const TITLE = "Seatline — workshop seat booking";
const DESCRIPTION =
  "Book a seat at a limited-capacity workshop. Every seat is handed out exactly once, even when everyone books at the same moment.";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(eventsQuery),
  component: Index,
  errorComponent: LoadError,
  notFoundComponent: () => <p className="p-10 text-center">Nothing here.</p>,
});

function LoadError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
      <p className="font-display text-2xl">The seat list didn't load.</p>
      <Button
        onClick={() => {
          router.invalidate();
          reset();
        }}
      >
        Try again
      </Button>
    </div>
  );
}

const whenFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

function Index() {
  // Seat counts refresh on their own so a rush shows up without reloading.
  const { data: events } = useSuspenseQuery({ ...eventsQuery, refetchInterval: 10_000 });
  const [selectedId, setSelectedId] = useState(
    () => events.find((e) => e.booking_open && e.seats_remaining > 0)?.id ?? events[0]?.id ?? "",
  );
  const selected = events.find((e) => e.id === selectedId);

  return (
    <div className="min-h-screen">
      <header className="border-b border-foreground">
        <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-x-8 gap-y-2 px-5 py-6">
          <p className="font-display text-3xl font-bold tracking-tight">
            Seatline<span className="text-signal">.</span>
          </p>
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
            Limited-capacity workshop booking
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 pb-24">
        <section className="py-12">
          <h1 className="max-w-3xl font-display text-4xl font-bold leading-tight sm:text-6xl">
            Every seat is sold once. <span className="text-signal">Exactly once.</span>
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-muted-foreground">
            Pick a workshop and book. Requests are served one at a time per workshop, and a retried
            request returns the booking it already made instead of taking another seat.
          </p>
        </section>

        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
          <section aria-labelledby="events-heading">
            <h2 id="events-heading" className="mb-4 font-mono text-xs uppercase tracking-widest">
              Workshops
              <span className="ml-3 normal-case tracking-normal text-muted-foreground">
                <span className="mr-1.5 inline-block size-2 rounded-full bg-signal align-middle" />
                seat counts update live
              </span>
            </h2>
            <ul className="space-y-4">
              {events.map((event) => (
                <li key={event.id}>
                  <EventCard
                    event={event}
                    selected={event.id === selectedId}
                    onSelect={() => setSelectedId(event.id)}
                  />
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="book-heading" className="lg:sticky lg:top-6 lg:self-start">
            <h2 id="book-heading" className="mb-4 font-mono text-xs uppercase tracking-widest">
              Book
            </h2>
            {selected ? (
              <BookingPanel key={selected.id} event={selected} />
            ) : (
              <p className="text-muted-foreground">No workshops are scheduled.</p>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

function EventCard({
  event,
  selected,
  onSelect,
}: {
  event: EventSummary;
  selected: boolean;
  onSelect: () => void;
}) {
  const taken = event.capacity - event.seats_remaining;
  const soldOut = event.seats_remaining === 0;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`w-full cursor-pointer border bg-card p-5 text-left transition-shadow focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring ${
        selected ? "border-foreground shadow-[6px_6px_0_0_var(--signal)]" : "border-border hover:border-foreground"
      }`}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
        <div className="min-w-0">
          <h3 className="font-display text-2xl font-bold">{event.title}</h3>
          <p className="mt-1 font-mono text-xs text-muted-foreground">
            {whenFormat.format(new Date(event.starts_at))} UTC · {event.location}
          </p>
        </div>
        <p className="shrink-0 text-right font-mono">
          <span className={`block text-3xl font-medium ${soldOut ? "text-signal" : ""}`}>
            {event.seats_remaining}
          </span>
          <span className="text-xs text-muted-foreground">of {event.capacity} left</span>
        </p>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">{event.description}</p>
      <div
        className="mt-4 h-2 w-full bg-muted"
        role="img"
        aria-label={`${taken} of ${event.capacity} seats taken`}
      >
        <div className="h-full bg-signal" style={{ width: `${(taken / event.capacity) * 100}%` }} />
      </div>
      {soldOut ? (
        <p className="mt-2 font-mono text-xs uppercase tracking-widest text-signal">Sold out</p>
      ) : null}
    </button>
  );
}

type Outcome = { ok: true; booking: Booking } | { ok: false; message: string };

function BookingPanel({ event }: { event: EventSummary }) {
  const queryClient = useQueryClient();
  const book = useServerFn(createBooking);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [seats, setSeats] = useState(1);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // One key per attempt: pressing Book again after a dropped connection resends
  // the same key, so it can never take a second set of seats.
  const retryKey = useRef<string | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: eventsQuery.queryKey });

  const bookMutation = useMutation({
    mutationFn: (idempotencyKey: string) =>
      book({ data: { eventId: event.id, name, email, seats, idempotencyKey } }),
    onSuccess: (result) => {
      retryKey.current = null;
      setOutcome(result.ok ? { ok: true, booking: result.booking } : { ok: false, message: result.message });
      void refresh();
    },
  });

  const edited = () => {
    retryKey.current = null;
    bookMutation.reset();
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    retryKey.current ??= crypto.randomUUID();
    setOutcome(null);
    bookMutation.mutate(retryKey.current);
  };

  if (outcome?.ok) {
    return (
      <BookingTicket
        booking={outcome.booking}
        eventTitle={event.title}
        showLink
        onChange={(booking) => setOutcome({ ok: true, booking })}
        extra={
          <Button variant="ghost" onClick={() => setOutcome(null)}>
            Book for someone else
          </Button>
        }
      />
    );
  }

  const maxSeats = Math.min(event.max_seats_per_booking, Math.max(event.seats_remaining, 1));
  const closed = !event.booking_open || event.seats_remaining === 0;

  return (
    <form onSubmit={onSubmit} className="space-y-5 border border-foreground bg-card p-5">
      <div>
        <p className="font-display text-2xl font-bold">{event.title}</p>
        <p className="mt-1 font-mono text-xs text-muted-foreground">
          Up to {event.max_seats_per_booking} seat(s) per person · one booking per email
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="name">Name</Label>
        <Input
          id="name"
          required
          maxLength={120}
          autoComplete="name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            edited();
          }}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          required
          maxLength={254}
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            edited();
          }}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="seats">Seats</Label>
        <select
          id="seats"
          value={Math.min(seats, maxSeats)}
          onChange={(e) => {
            setSeats(Number(e.target.value));
            edited();
          }}
          className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
        >
          {Array.from({ length: maxSeats }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>

      {outcome && !outcome.ok ? (
        <p role="alert" className="border-l-4 border-signal bg-muted p-3 text-sm">
          {outcome.message}
        </p>
      ) : null}
      {bookMutation.isError ? (
        <p role="alert" className="border-l-4 border-signal bg-muted p-3 text-sm">
          Couldn't reach the server. Press the button again — it won't book a second time.
        </p>
      ) : null}

      <Button
        type="submit"
        size="lg"
        disabled={closed || bookMutation.isPending}
        className="w-full bg-signal text-signal-foreground hover:bg-signal/90"
      >
        {event.seats_remaining === 0
          ? "Sold out"
          : !event.booking_open
            ? "Booking closed"
            : bookMutation.isPending
              ? "Booking…"
              : bookMutation.isError
                ? "Try again"
                : `Book ${Math.min(seats, maxSeats)} seat${Math.min(seats, maxSeats) > 1 ? "s" : ""}`}
      </Button>
    </form>
  );
}
