// Pieces every role's case view shares.
import { ArrowRight, Check, CircleAlert, Clock, Lock, Sparkles } from "lucide-react";
import { useState } from "react";
import type { CaseStatus, Role } from "../../shared/domain";
import type { CaseListItem, EventView } from "../../shared/views";
import { actorLabel, categoryLabel, clock, dueIn, holderText, SEVERITY_TONE, STATUS_TONE, statusLabel, when } from "../lib";
import { Badge, cn } from "../ui";
import { eventKind, eventLabel, Provenance } from "./provenance";

/** Noise cases waiting at AWAITING_ASSIGNMENT need the manager, not a vendor: say so. */
export const StatusBadge = ({ status, category }: { status: CaseListItem["status"]; category?: CaseListItem["category"] }) =>
  category === "NOISE" && status === "AWAITING_ASSIGNMENT" ? <Badge tone="warn">To handle</Badge> : <Badge tone={STATUS_TONE[status]}>{statusLabel(status)}</Badge>;
export const SeverityBadge = ({ severity }: { severity: CaseListItem["severity"] }) =>
  severity === "ROUTINE" ? <Badge tone="outline">Routine</Badge> : <Badge tone={SEVERITY_TONE[severity]}>{severity === "EMERGENCY" ? "Emergency" : "Urgent"}</Badge>;

/**
 * The product's core idea made visible: every case has a state, an owner, a next action.
 * When the viewer is the one the case is waiting on, it is marked in hi-vis orange.
 */
export function NextActionBar({ c, viewer }: { c: Pick<CaseListItem, "status" | "holder" | "nextAction" | "nextActionDueAt" | "overdue" | "category">; viewer: Role }) {
  const h = holderText(c.holder, viewer);
  const due = dueIn(c.nextActionDueAt);
  if (c.holder === "NONE") {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm shadow-card" data-testid="next-action">
        <StatusBadge status={c.status} category={c.category} />
        <span className="text-muted">{c.status === "RESOLVED" ? "This case is closed." : "This case was cancelled."}</span>
      </div>
    );
  }
  return (
    <div
      className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border px-4 py-3 text-sm shadow-card", h.mine ? "border-[#f3c4a3] bg-move-soft" : "border-line bg-surface")}
      data-testid="next-action"
    >
      <span className={cn("inline-flex items-center gap-2 font-semibold", h.mine ? "text-[#a4400a]" : "text-ink")}>
        {h.mine && <span className="size-2 rounded-full bg-move" aria-hidden />}
        {h.text}
      </span>
      <span className="flex min-w-0 items-center gap-2 text-ink-2">
        <ArrowRight className="size-4 shrink-0 text-faint" aria-hidden />
        {c.nextAction}
      </span>
      <span className="ml-auto flex items-center gap-3">
        {due && (
          <span className={cn("flex items-center gap-1.5 text-xs", due.overdue ? "font-medium text-danger" : "text-muted")}>
            {due.overdue ? <CircleAlert className="size-3.5" /> : <Clock className="size-3.5" />}
            {due.text}
          </span>
        )}
        <StatusBadge status={c.status} category={c.category} />
      </span>
    </div>
  );
}

/** The main path in six plain steps. Side states (escalated, cancelled) are told by the badge and the panels instead. */
const STEPS: { label: string; statuses: CaseStatus[] }[] = [
  { label: "Reported", statuses: ["NEW", "TRIAGED"] },
  { label: "Vendor", statuses: ["AWAITING_ASSIGNMENT", "AWAITING_VENDOR", "REOPENED"] },
  { label: "Scheduling", statuses: ["AWAITING_APPROVAL", "SCHEDULING", "SCHEDULED"] },
  { label: "Repair", statuses: ["IN_PROGRESS"] },
  { label: "Confirmation", statuses: ["AWAITING_VERIFICATION"] },
  { label: "Resolved", statuses: ["RESOLVED"] },
];

export function CaseProgress({ status }: { status: CaseListItem["status"] }) {
  const index = STEPS.findIndex((s) => s.statuses.includes(status));
  if (index < 0) return null;
  const done = status === "RESOLVED";
  return (
    <div aria-label={`Progress: step ${index + 1} of ${STEPS.length}, ${STEPS[index].label}`}>
      <ol className="grid grid-cols-6 gap-1.5" aria-hidden>
        {STEPS.map((s, i) => (
          <li key={s.label} className="min-w-0">
            <span className={cn("block h-1 rounded-full", i < index || done ? "bg-ink/75" : i === index ? "bg-move" : "bg-line")} />
            <span className={cn("mt-1.5 hidden items-center gap-1 truncate text-[11px] sm:flex", i === index && !done ? "font-semibold text-ink" : i < index || done ? "text-ink-2" : "text-faint")}>
              {(i < index || done) && <Check className="size-3 shrink-0" />}
              {s.label}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-1.5 text-[11px] text-muted sm:hidden">
        Step {index + 1} of {STEPS.length}: <span className="font-medium text-ink-2">{STEPS[index].label}</span>
      </p>
    </div>
  );
}

const DOT: Record<string, string> = { RESIDENT: "bg-who-resident", MANAGER: "bg-ink", CONTRACTOR: "bg-who-vendor", SYSTEM: "bg-who-system", AGENT: "bg-ai" };

/** Bookkeeping that is true but rarely what a reader is looking for: folded into the step it belongs to. */
const MINOR = new Set(["MANAGERS_NOTIFIED", "VENDOR_ACCEPTED_NOTICE", "SPEND_APPROVED_NOTICE", "OFFER_EXPIRED_NOTICE", "VENDOR_DECLINED_NOTICE", "VERIFICATION_REMINDER", "AI_REASSESS_REQUESTED", "DISCOVERY_REUSED", "NO_VENDOR_LOGIN"]);
const GROUP_WINDOW_MS = 3 * 60_000;
type Entry = { lead: EventView; more: EventView[] };

/** Relay's own consecutive steps (triage, routing, notices) read as one entry; bookkeeping joins the step before it. */
export function groupEvents(events: EventView[]): Entry[] {
  const out: Entry[] = [];
  for (const e of events) {
    const last = out.at(-1);
    const close = last && Math.abs(new Date(e.at).getTime() - new Date((last.more.at(-1) ?? last.lead).at).getTime()) < GROUP_WINDOW_MS;
    if (last && close && e.actorRole === "SYSTEM" && (last.lead.actorRole === "SYSTEM" || MINOR.has(e.type))) last.more.push(e);
    else out.push({ lead: e, more: [] });
  }
  return out;
}

/** One short chip for Relay AI's entries only: a suggestion is never shown like something that was done. */
function AiChip({ e }: { e: EventView }) {
  const kind = eventKind(e);
  if (e.actorRole !== "AGENT" && e.type !== "MESSAGE_TO_RESIDENT") return null;
  const label = e.type === "MESSAGE_TO_RESIDENT" ? "Approved by a manager" : kind === "ai-proposal" ? "Suggestion" : kind === "failed" ? "Failed" : kind === "skipped" ? "Unavailable" : "Done under policy";
  return <Provenance kind={kind} label={label} />;
}

/**
 * Chronological history. Each entry says who did what and when. By default Relay's own steps are grouped and the
 * technical detail (status transitions, who could see it, the exact provenance) is one click away; `provenance`
 * (managers) adds a switch to see every event exactly as recorded.
 */
export function Timeline({ events, compact, provenance }: { events: EventView[]; compact?: boolean; provenance?: boolean }) {
  const [all, setAll] = useState(false);
  const entries = groupEvents(events);
  const hidden = events.length - entries.length;
  return (
    <div>
      {provenance && (
        <div className="mb-4 flex flex-wrap items-center gap-1 text-xs" role="tablist" aria-label="History view">
          {[
            [false, "Key moments"],
            [true, `Every event (${events.length})`],
          ].map(([v, label]) => (
            <button key={String(v)} role="tab" aria-selected={all === v} onClick={() => setAll(v as boolean)} className={cn("rounded-full px-2.5 py-1", all === v ? "bg-ink text-white" : "text-muted hover:bg-sunk hover:text-ink")}>
              {label as string}
            </button>
          ))}
          {!all && hidden > 0 && <span className="ml-1 text-faint">{hidden} routine updates folded in</span>}
        </div>
      )}
      <ol className="relative space-y-5 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-line" data-testid="timeline">
        {all
          ? events.map((e) => <RawEvent key={e.id} e={e} />)
          : entries.map((g) => <EntryItem key={g.lead.id} g={g} compact={compact} manager={!!provenance} />)}
      </ol>
    </div>
  );
}

function Who({ e, compact }: { e: EventView; compact?: boolean }) {
  return (
    <>
      <span className="font-medium text-ink-2">{e.actorName}</span>
      {e.actorRole === "AGENT" ? <Sparkles className="size-3 text-ai" aria-label="Relay AI" /> : !compact && e.actorRole !== "SYSTEM" && <span>{actorLabel(e.actorRole)}</span>}
    </>
  );
}

function Time({ at }: { at: string }) {
  return (
    <time className="tnum" dateTime={at} title={new Date(at).toLocaleString()}>
      {when(at)}
      {when(at).includes("ago") || when(at) === "just now" ? ` · ${clock(at)}` : ""}
    </time>
  );
}

function EntryItem({ g, compact, manager }: { g: Entry; compact?: boolean; manager: boolean }) {
  const [open, setOpen] = useState(false);
  const { lead } = g;
  const last = [lead, ...g.more].reverse().find((e) => e.toStatus && e.fromStatus !== e.toStatus);
  const managersOnly = manager && [lead, ...g.more].every((e) => e.audience !== "EVERYONE");
  return (
    <li className="relative pl-6">
      <span className={cn("absolute top-1.5 left-0 size-[11px] rounded-full ring-4 ring-surface", DOT[lead.actorRole] ?? "bg-faint")} aria-hidden />
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <Who e={lead} compact={compact} />
        <AiChip e={lead} />
        <Time at={lead.at} />
        {managersOnly && <Lock className="size-3 text-faint" aria-label="Managers only" />}
      </div>
      <p className="mt-1 text-sm leading-relaxed text-ink">{lead.message}</p>
      {(g.more.length > 0 || (manager && last && last.toStatus !== "NEW")) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {last?.toStatus && last.toStatus !== "NEW" && <span className="inline-flex items-center gap-1">Now: <span className="font-medium text-ink-2">{statusLabel(last.toStatus)}</span></span>}
          {g.more.length > 0 && (
            <button className="font-medium hover:text-ink" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? "Hide" : `+ ${g.more.length} more update${g.more.length === 1 ? "" : "s"}`}
            </button>
          )}
        </div>
      )}
      {g.more.length > 0 && (
        <ul className={cn("mt-2 space-y-1.5 border-l-2 border-line pl-3", !open && "hidden")}>
          {g.more.map((e) => (
            <li key={e.id} className="text-[13px] text-ink-2">
              {e.message}
              {manager && e.audience !== "EVERYONE" && <Lock className="ml-1.5 inline size-3 text-faint" aria-label="Managers only" />}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** One event exactly as recorded, with its provenance, transition and audience (the manager's "every event" view). */
function RawEvent({ e }: { e: EventView }) {
  return (
    <li className="relative pl-6">
      <span className={cn("absolute top-1.5 left-0 size-[11px] rounded-full ring-4 ring-surface", DOT[e.actorRole] ?? "bg-faint")} aria-hidden />
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-muted">
        <span className="font-medium text-ink-2">{e.actorName}</span>
        <Provenance kind={eventKind(e)} label={eventLabel(e)} />
        <Time at={e.at} />
        <span className="font-mono text-[10.5px] text-faint">{e.type}</span>
        {e.audience !== "EVERYONE" && (
          <Badge tone="outline" className="px-1.5 py-0">
            {e.audience === "MANAGEMENT" ? "Managers only" : "Managers and vendor"}
          </Badge>
        )}
      </div>
      <p className="mt-0.5 text-sm text-ink">{e.message}</p>
      {e.toStatus && e.fromStatus && e.fromStatus !== e.toStatus && (
        <p className="mt-0.5 text-xs text-muted">
          {statusLabel(e.fromStatus)} <ArrowRight className="inline size-3" /> {statusLabel(e.toStatus)}
        </p>
      )}
    </li>
  );
}

export const CaseMeta = ({ c }: { c: CaseListItem }) => (
  <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
    <span className="font-mono text-[13px] font-medium text-ink-2">{c.ref}</span>
    <SeverityBadge severity={c.severity} />
    <Badge tone="outline">{categoryLabel(c.category)}</Badge>
    <span>
      {c.propertyName}, unit {c.unitLabel}
    </span>
  </div>
);
