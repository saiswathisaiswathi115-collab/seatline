import { createClient } from "@supabase/supabase-js";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";

import {
  rpcResultSchema,
  type BookingInput,
  type EventSummary,
  type RpcResult,
} from "./booking-schema";

// Public reads go through the publishable key; only list_events is open to it.
function publicClient() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Backend connection is not configured.");
  return createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) {
          headers.delete("Authorization");
        }
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
}

export async function listEvents(): Promise<EventSummary[]> {
  const { data, error } = await publicClient().rpc("list_events");
  if (error) throw new Error(`list_events failed: ${error.message}`);
  return data ?? [];
}

export async function getEvent(eventId: string): Promise<EventSummary | null> {
  const { data, error } = await publicClient().rpc("list_events").eq("id", eventId).maybeSingle();
  if (error) throw new Error(`list_events failed: ${error.message}`);
  return data ?? null;
}

// All seat rules live in the database functions below; this layer only calls them.
export async function bookSeats(
  eventId: string,
  input: BookingInput,
  idempotencyKey: string,
): Promise<RpcResult> {
  const { data, error } = await supabaseAdmin.rpc("book_seats", {
    p_event_id: eventId,
    p_name: input.name,
    p_email: input.email,
    p_seats: input.seats,
    p_idempotency_key: idempotencyKey,
  });
  if (error) throw new Error(`book_seats failed: ${error.message}`);
  return rpcResultSchema.parse(data);
}

export async function getBooking(bookingId: string, token: string): Promise<RpcResult> {
  const { data, error } = await supabaseAdmin.rpc("get_booking", {
    p_booking_id: bookingId,
    p_token: token,
  });
  if (error) throw new Error(`get_booking failed: ${error.message}`);
  return rpcResultSchema.parse(data);
}

export async function cancelBooking(bookingId: string, token: string): Promise<RpcResult> {
  const { data, error } = await supabaseAdmin.rpc("cancel_booking", {
    p_booking_id: bookingId,
    p_token: token,
  });
  if (error) throw new Error(`cancel_booking failed: ${error.message}`);
  return rpcResultSchema.parse(data);
}
