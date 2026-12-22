import type { RecordDraft } from "../normalize";

export type { RecordDraft };

export interface SourceContext {
  now: Date;
  /** When true, adapters should still fetch but avoid hammering (e.g. skip deep pagination). */
  quick?: boolean;
  log: (msg: string) => void;
}

export interface SourceAdapter {
  source: import("../../types").SourceDef;
  /** Fetch + transform records. Throws on fatal error. */
  fetch: (ctx: SourceContext) => Promise<RecordDraft[]>;
}
