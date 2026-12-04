import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import type { Booking } from "@/lib/booking-schema";
import { cancelMyBooking } from "@/lib/booking.functions";
import { eventsQuery } from "@/lib/events-query";

export function BookingTicket({
  booking,
  eventTitle,
  onChange,
  showLink = false,
  extra,
}: {
  booking: Booking;
  eventTitle: string;
  onChange: (booking: Booking) => void;
  showLink?: boolean;
  extra?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const cancel = useServerFn(cancelMyBooking);
  const [copied, setCopied] = useState(false);
  const cancelMutation = useMutation({
    mutationFn: () => cancel({ data: { bookingId: booking.id, token: booking.manage_token } }),
    onSuccess: (result) => {
      if (result.ok) onChange(result.booking);
      void queryClient.invalidateQueries({ queryKey: eventsQuery.queryKey });
    },
  });
  const cancelled = booking.status === "cancelled";
  const cancelFailed = cancelMutation.isError || cancelMutation.data?.ok === false;

  // The private token rides in the link's # part, which browsers never send to a server.
  const copyLink = async () => {
    await navigator.clipboard.writeText(
      `${window.location.origin}/booking/${booking.id}#${booking.manage_token}`,
    );
    setCopied(true);
  };

  return (
    <div className="border border-foreground bg-card">
      <div className="border-b border-dashed border-foreground p-5">
        <p className="font-mono text-xs uppercase tracking-widest text-signal">
          {cancelled ? "Booking cancelled" : "Booking confirmed"}
        </p>
        <p className="mt-2 font-display text-2xl font-bold">{eventTitle}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {booking.name} · {booking.email}
        </p>
      </div>
      <dl className="space-y-3 p-5 font-mono text-sm">
        <div>
          <dt className="text-xs uppercase tracking-widest text-muted-foreground">
            {cancelled ? "Seats released" : "Your seats"}
          </dt>
          <dd className="mt-1 text-2xl font-medium">
            {cancelled ? booking.seat_count : booking.seats.map((s) => `#${s}`).join("  ")}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-widest text-muted-foreground">Booking id</dt>
          <dd className="mt-1 break-all">{booking.id}</dd>
        </div>
      </dl>
      {showLink && !cancelled ? (
        <div className="border-t border-border p-5">
          <p className="text-sm text-muted-foreground">
            Keep your private booking link to view or cancel later. Anyone with it can cancel.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={copyLink}>
              {copied ? "Link copied" : "Copy booking link"}
            </Button>
            <Button variant="ghost" asChild>
              <Link
                to="/booking/$bookingId"
                params={{ bookingId: booking.id }}
                hash={booking.manage_token}
              >
                Open booking page
              </Link>
            </Button>
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2 border-t border-border p-5">
        {cancelled ? null : (
          <Button
            variant="outline"
            disabled={cancelMutation.isPending}
            onClick={() => cancelMutation.mutate()}
          >
            {cancelMutation.isPending ? "Cancelling…" : "Cancel booking"}
          </Button>
        )}
        {extra}
      </div>
      {cancelFailed ? (
        <p role="alert" className="px-5 pb-5 text-sm text-destructive">
          The booking couldn't be cancelled. Try again.
        </p>
      ) : null}
    </div>
  );
}
