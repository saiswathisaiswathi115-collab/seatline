// Concurrency check for the booking API. Run: bun scripts/load-test.ts <base-url> <event-id> [buyers]
// Fires every buyer's request at once, each sent twice with the same Idempotency-Key
// (a simulated retry), then checks that no seat was handed out twice or invented.
const [base, eventId, buyersArg] = process.argv.slice(2);
if (!base || !eventId) {
  console.error("usage: bun scripts/load-test.ts <base-url> <event-id> [buyers]");
  process.exit(2);
}
const buyers = Number(buyersArg ?? 300);
const run = crypto.randomUUID().slice(0, 8);
const api = `${base}/api/public/v1`;

type Attempt = { status: number; id?: string; seats?: number[]; code?: string; token?: string };

async function attempt(i: number): Promise<Attempt> {
  const res = await fetch(`${api}/events/${eventId}/bookings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": `load-${run}-${i}` },
    body: JSON.stringify({ name: `Buyer ${i}`, email: `buyer-${run}-${i}@example.com`, seats: 1 }),
  });
  const body = (await res.json()) as {
    booking?: { id: string; seats: number[]; manage_token: string };
    error?: { code: string };
  };
  return {
    status: res.status,
    ...(body.booking ? { id: body.booking.id, seats: body.booking.seats, token: body.booking.manage_token } : {}),
    ...(body.error ? { code: body.error.code } : {}),
  };
}

const before = (await (await fetch(`${api}/events/${eventId}`)).json()) as {
  event: { capacity: number; seats_remaining: number };
};
const free = before.event.seats_remaining;

const started = Date.now();
const pairs = await Promise.all(
  Array.from({ length: buyers }, (_, i) => Promise.all([attempt(i), attempt(i)])),
);
const ms = Date.now() - started;

const problems: string[] = [];
const seatOwner = new Map<number, string>();
const codes = new Map<string, number>();
let confirmed = 0;
for (const [a, b] of pairs) {
  if (!a || !b) continue;
  if (a.status !== b.status || a.id !== b.id) problems.push(`retry disagreed: ${JSON.stringify([a, b])}`);
  if (a.status === 201 && a.id && a.seats) {
    confirmed += 1;
    for (const seat of a.seats) {
      const owner = seatOwner.get(seat);
      if (owner && owner !== a.id) problems.push(`seat ${seat} given to two bookings`);
      if (seat < 1 || seat > before.event.capacity) problems.push(`seat ${seat} does not exist`);
      seatOwner.set(seat, a.id);
    }
  } else {
    const code = a.code ?? `http_${a.status}`;
    codes.set(code, (codes.get(code) ?? 0) + 1);
  }
}
const after = (await (await fetch(`${api}/events/${eventId}`)).json()) as {
  event: { seats_remaining: number };
};
const expected = Math.min(free, buyers);
if (confirmed !== expected) problems.push(`expected ${expected} bookings, got ${confirmed}`);
if (seatOwner.size !== expected) problems.push(`expected ${expected} distinct seats, got ${seatOwner.size}`);
if (after.event.seats_remaining !== free - expected) problems.push(`seats_remaining is ${after.event.seats_remaining}`);
for (const code of codes.keys()) if (code !== "sold_out") problems.push(`unexpected refusal: ${code}`);

console.log(
  JSON.stringify(
    { buyers, requests: buyers * 2, ms, free_before: free, confirmed, distinct_seats: seatOwner.size,
      refused: Object.fromEntries(codes), seats_remaining_after: after.event.seats_remaining, problems },
    null,
    2,
  ),
);
process.exit(problems.length ? 1 : 0);
