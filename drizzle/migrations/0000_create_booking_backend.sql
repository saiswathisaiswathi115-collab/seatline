-- ============ Tables ============
CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  starts_at timestamptz NOT NULL,
  capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 10000),
  max_seats_per_booking integer NOT NULL DEFAULT 4 CHECK (max_seats_per_booking >= 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  seat_count integer NOT NULL CHECK (seat_count >= 1),
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 8 AND 200),
  manage_token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
-- One confirmed booking per email per event (fairness cap).
CREATE UNIQUE INDEX bookings_one_confirmed_per_email_idx
  ON public.bookings (event_id, email) WHERE status = 'confirmed';

-- One row per physical seat. The primary key makes a seat exist exactly once,
-- and a seat row holds at most one booking.
CREATE TABLE public.seats (
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  seat_no integer NOT NULL CHECK (seat_no >= 1),
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  PRIMARY KEY (event_id, seat_no)
);
CREATE INDEX seats_booking_id_idx ON public.seats (booking_id) WHERE booking_id IS NOT NULL;
CREATE INDEX seats_free_idx ON public.seats (event_id, seat_no) WHERE booking_id IS NULL;

-- ============ Grants / RLS (server-only tables: no anon or authenticated access) ============
GRANT ALL ON public.events, public.bookings, public.seats TO service_role;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seats ENABLE ROW LEVEL SECURITY;

-- ============ Seat generation + fixed capacity ============
CREATE FUNCTION public.events_generate_seats()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.seats (event_id, seat_no)
  SELECT NEW.id, g FROM generate_series(1, NEW.capacity) AS g;
  RETURN NEW;
END $$;

CREATE TRIGGER events_generate_seats_trg
AFTER INSERT ON public.events
FOR EACH ROW EXECUTE FUNCTION public.events_generate_seats();

CREATE FUNCTION public.events_capacity_is_fixed()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.capacity <> OLD.capacity THEN
    RAISE EXCEPTION 'capacity is fixed once an event is created';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER events_capacity_is_fixed_trg
BEFORE UPDATE ON public.events
FOR EACH ROW EXECUTE FUNCTION public.events_capacity_is_fixed();

-- ============ Public read: events with seats remaining ============
CREATE FUNCTION public.list_events()
RETURNS TABLE (
  id uuid, slug text, title text, description text, location text,
  starts_at timestamptz, capacity integer, seats_remaining integer,
  max_seats_per_booking integer, booking_open boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.id, e.slug, e.title, e.description, e.location, e.starts_at, e.capacity,
         (SELECT count(*)::integer FROM public.seats s
           WHERE s.event_id = e.id AND s.booking_id IS NULL),
         e.max_seats_per_booking,
         e.starts_at > now()
  FROM public.events e
  ORDER BY e.starts_at
$$;

-- ============ Booking payload ============
CREATE FUNCTION public.booking_payload(b public.bookings)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'id', b.id,
    'event_id', b.event_id,
    'name', b.name,
    'email', b.email,
    'seat_count', b.seat_count,
    'seats', COALESCE((SELECT jsonb_agg(s.seat_no ORDER BY s.seat_no)
                         FROM public.seats s WHERE s.booking_id = b.id), '[]'::jsonb),
    'status', b.status,
    'manage_token', b.manage_token,
    'created_at', b.created_at,
    'cancelled_at', b.cancelled_at
  )
$$;

-- ============ Book seats: atomic + idempotent ============
CREATE FUNCTION public.book_seats(
  p_event_id uuid, p_name text, p_email text, p_seats integer, p_idempotency_key text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event public.events%ROWTYPE;
  v_booking public.bookings%ROWTYPE;
  v_email text := lower(btrim(p_email));
  v_free integer;
  v_assigned integer;
BEGIN
  -- Every booking and cancellation for an event queues on this row lock,
  -- so seats are handed out one request at a time.
  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'event_not_found');
  END IF;

  -- Retry of a request we already processed: return the original booking.
  SELECT * INTO v_booking FROM public.bookings WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_booking.event_id <> p_event_id OR v_booking.email <> v_email OR v_booking.seat_count <> p_seats THEN
      RETURN jsonb_build_object('ok', false, 'code', 'idempotency_key_reused');
    END IF;
    RETURN jsonb_build_object('ok', true, 'replayed', true, 'booking', public.booking_payload(v_booking));
  END IF;

  IF v_event.starts_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'booking_closed');
  END IF;

  IF p_seats IS NULL OR p_seats < 1 OR p_seats > v_event.max_seats_per_booking THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_seat_count',
                              'max_seats_per_booking', v_event.max_seats_per_booking);
  END IF;

  IF EXISTS (SELECT 1 FROM public.bookings
              WHERE event_id = p_event_id AND email = v_email AND status = 'confirmed') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'already_booked');
  END IF;

  SELECT count(*) INTO v_free FROM public.seats
   WHERE event_id = p_event_id AND booking_id IS NULL;
  IF v_free < p_seats THEN
    RETURN jsonb_build_object('ok', false,
      'code', CASE WHEN v_free = 0 THEN 'sold_out' ELSE 'not_enough_seats' END,
      'seats_remaining', v_free);
  END IF;

  BEGIN
    INSERT INTO public.bookings (event_id, name, email, seat_count, idempotency_key, manage_token)
    VALUES (p_event_id, btrim(p_name), v_email, p_seats, p_idempotency_key,
            replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
    RETURNING * INTO v_booking;

    UPDATE public.seats s SET booking_id = v_booking.id
     WHERE s.event_id = p_event_id
       AND s.seat_no IN (SELECT f.seat_no FROM public.seats f
                          WHERE f.event_id = p_event_id AND f.booking_id IS NULL
                          ORDER BY f.seat_no LIMIT p_seats);
    GET DIAGNOSTICS v_assigned = ROW_COUNT;
    IF v_assigned <> p_seats THEN
      RAISE EXCEPTION 'seat assignment mismatch: wanted %, got %', p_seats, v_assigned;
    END IF;
  EXCEPTION WHEN unique_violation THEN
    -- Same key raced in through another event; nothing in this block was kept.
    RETURN jsonb_build_object('ok', false, 'code', 'idempotency_key_reused');
  END;

  RETURN jsonb_build_object('ok', true, 'replayed', false, 'booking', public.booking_payload(v_booking));
END $$;

-- ============ Read / cancel a booking with its private token ============
CREATE FUNCTION public.get_booking(p_booking_id uuid, p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
BEGIN
  SELECT * INTO v_booking FROM public.bookings
   WHERE id = p_booking_id AND manage_token = p_token;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'booking_not_found');
  END IF;
  RETURN jsonb_build_object('ok', true, 'booking', public.booking_payload(v_booking));
END $$;

CREATE FUNCTION public.cancel_booking(p_booking_id uuid, p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event_id uuid;
  v_booking public.bookings%ROWTYPE;
BEGIN
  SELECT event_id INTO v_event_id FROM public.bookings
   WHERE id = p_booking_id AND manage_token = p_token;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'booking_not_found');
  END IF;

  -- Same lock order as book_seats: event first, then the booking.
  PERFORM 1 FROM public.events WHERE id = v_event_id FOR UPDATE;
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;

  IF v_booking.status = 'confirmed' THEN
    UPDATE public.seats SET booking_id = NULL WHERE booking_id = v_booking.id;
    UPDATE public.bookings SET status = 'cancelled', cancelled_at = now()
     WHERE id = v_booking.id RETURNING * INTO v_booking;
  END IF;

  RETURN jsonb_build_object('ok', true, 'booking', public.booking_payload(v_booking));
END $$;

-- ============ Function privileges ============
REVOKE EXECUTE ON FUNCTION public.events_generate_seats() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.events_capacity_is_fixed() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.booking_payload(public.bookings) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.book_seats(uuid, text, text, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_booking(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cancel_booking(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.booking_payload(public.bookings) TO service_role;
GRANT EXECUTE ON FUNCTION public.book_seats(uuid, text, text, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_booking(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_booking(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_events() TO anon, authenticated, service_role;

-- ============ Sample workshops ============
INSERT INTO public.events (id, slug, title, description, location, starts_at, capacity, max_seats_per_booking) VALUES
  ('11111111-1111-4111-8111-111111111111', 'wheel-throwing-basics', 'Wheel Throwing Basics',
   'Three hours at the wheel: centre, pull and trim your first two bowls.', 'Studio A, Kiln Lane', '2027-01-16 10:00:00+00', 12, 2),
  ('22222222-2222-4222-8222-222222222222', 'sourdough-from-scratch', 'Sourdough from Scratch',
   'Mix, fold, shape and bake. Take home a loaf and a jar of starter.', 'The Test Kitchen', '2027-01-23 09:30:00+00', 24, 4),
  ('33333333-3333-4333-8333-333333333333', 'film-photography-walk', 'Film Photography Walk',
   'Load a 35mm camera, meter by eye and shoot one roll around the old harbour.', 'Harbour Gate', '2027-02-06 14:00:00+00', 40, 4);