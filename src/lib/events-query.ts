import { queryOptions } from "@tanstack/react-query";

import { getEvents } from "./booking.functions";

export const eventsQuery = queryOptions({ queryKey: ["events"], queryFn: () => getEvents() });
