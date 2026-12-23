"use client";

import { useEffect } from "react";
import { recordView } from "@/lib/localStore";

/** Invisible mount hook: records the event as "viewed" in localStorage for personalization. */
export function RecordView({ eventId }: { eventId: number }) {
  useEffect(() => {
    recordView(eventId);
  }, [eventId]);
  return null;
}
