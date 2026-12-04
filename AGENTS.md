<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Booking backend

- Seat rules (capacity, one confirmed booking per email per event, one booking per idempotency key) are enforced inside the Postgres functions `book_seats` / `cancel_booking`, which lock the event row first. Why: the invariant must hold under concurrency whatever calls it; never re-implement or pre-check it in TypeScript.
- `seats` holds one row per physical seat; a booking owns seats by setting `seats.booking_id`. Why: a seat cannot exist twice or belong to two bookings.
- Booking tables have no anon/authenticated access; write functions are `service_role`-only and called from `src/lib/booking.server.ts`. Only `list_events` is open to the publishable key. Why: the HTTP layer is the single validated entry point.
- `BookingTicket` and the `/booking/$bookingId` page carry the manage token only in the URL fragment. Why: fragments never reach server logs.
- The public HTTP API lives under `src/routes/api/public/v1/`; route files stay thin and lazy-import `src/lib/booking-api.server.ts`. Why: route files are client-reachable. The UI's server functions call the same `booking.server.ts` helpers.
- `scripts/load-test.ts <base-url> <event-id> [buyers]` is the concurrency check: run it against a throwaway event after changing booking SQL.
