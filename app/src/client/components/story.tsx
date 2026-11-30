// The case "story", kept in two clearly separate parts for every role: what the resident reported (a chat or form in
// their own words; a call as the voice assistant wrote it down and read it back, with the call itself word for word),
// and how Relay understood it (labelled by who produced it). Relay AI's proposals are a third part, shown
// only to managers on the case workspace.
import { Bot, ClipboardList, Mic, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { CaseDetail } from "../../shared/views";
import { categoryLabel, clock, when } from "../lib";
import { Badge, cn, Disclosure, Notice, Panel } from "../ui";

const SOURCE: Record<CaseDetail["triageSource"], string> = {
  RULES: "Sorted by Relay's rules from the form",
  AGENT: "Understood by Relay's assistant in the chat",
  VOICE_AGENT: "Understood by Relay's voice assistant",
  MANAGER: "Classified by a manager",
};
const CHANNEL: Record<CaseDetail["channel"], { label: string; icon: ReactNode }> = {
  VOICE: { label: "Phone call with Relay", icon: <Mic /> },
  CHAT: { label: "Chat with Relay", icon: <Bot /> },
  TEXT: { label: "Report form", icon: <ClipboardList /> },
};

/** What the resident reported, never rewritten after filing; for a call, with the call itself word for word. */
export function ReportedWords({ c, className }: { c: CaseDetail; className?: string }) {
  const ch = CHANNEL[c.channel] ?? CHANNEL.TEXT;
  const first = c.residentName.split(" ")[0];
  return (
    <section className={className}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted [&_svg]:size-3.5">
        <span className="eyebrow text-muted!">{c.viewerRole === "RESIDENT" ? "What you reported" : `What ${first} reported`}</span>
        <span className="inline-flex items-center gap-1">
          {ch.icon}
          {ch.label}
        </span>
        <span>
          · {when(c.createdAt)}
          {when(c.createdAt).includes("ago") ? ` (${clock(c.createdAt)})` : ""}
        </span>
      </p>
      {c.emergency && (
        <Notice tone="danger" icon={<ShieldAlert />} title="Treated as an emergency" className="mt-3">
          {c.viewerRole === "RESIDENT" ? c.emergencyInstructions : "Routine dispatch is blocked until a manager handles the escalation."}
        </Notice>
      )}
      <blockquote className="prose-read mt-3 border-l-[3px] border-move/70 pl-4 text-[17px] leading-[1.6] whitespace-pre-line">“{c.description}”</blockquote>
      {c.channel === "VOICE" && (
        <p className="mt-2 pl-[19px] text-xs text-muted">
          Written down by Relay's voice assistant and read back to {c.viewerRole === "RESIDENT" ? "you" : first} for confirmation before filing.
        </p>
      )}
      {c.call && (
        <Disclosure summary={`The call, word for word (${c.call.length} lines)`} className="mt-3 pl-[19px]">
          <ol className="space-y-1.5 text-[13px] leading-relaxed">
            {c.call.map((l, i) => (
              <li key={i} className="flex gap-2">
                <span className={cn("w-14 shrink-0 font-medium", l.who === "resident" ? "text-ink" : "text-muted")}>{l.who === "resident" ? (c.viewerRole === "RESIDENT" ? "You" : first) : "Relay"}</span>
                <span className={l.who === "resident" ? "text-ink" : "text-ink-2"}>{l.text}</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-muted">As speech recognition heard it.</p>
        </Disclosure>
      )}
      {c.related.length > 0 && (
        <p className="mt-3 text-xs text-muted">
          Filed from the same report:{" "}
          {c.related.map((r, i) => (
            <span key={r.id}>
              {i > 0 && ", "}
              <a className="underline underline-offset-2 hover:text-ink" href={c.viewerRole === "MANAGER" ? `/ops/cases/${r.id}` : c.viewerRole === "CONTRACTOR" ? `/jobs/${r.id}` : `/my/cases/${r.id}`}>
                {r.ref} {r.title}
              </a>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

/** Relay's interpretation: its summary, the classification and why, and what is known, assumed and still unknown. */
export function RelayReading({ c, className }: { c: CaseDetail; className?: string }) {
  const ai = c.triageSource === "AGENT" || c.triageSource === "VOICE_AGENT";
  const reading = c.observations.length > 0 || c.assumptions.length > 0 || c.openQuestions.length > 0;
  return (
    <section className={className}>
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span className="eyebrow text-muted!">How Relay understood it</span>
        {ai && (
          <Badge tone="ai" className="px-1.5 py-0">
            <Bot /> AI
          </Badge>
        )}
        <span>{SOURCE[c.triageSource]}</span>
      </p>
      {/* A form report's rule summary only repeats its answers (listed below), so it is shown for conversations only. */}
      {c.viewerRole !== "CONTRACTOR" && c.summary && !(c.triageSource === "RULES" && c.answers.length > 0) && <p className="prose-read mt-2 text-[15px]">{c.summary}</p>}
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <Badge tone="outline">{categoryLabel(c.category)}</Badge>
        {c.severity !== "ROUTINE" ? <Badge tone={c.severity === "EMERGENCY" ? "danger" : "warn"}>{c.severity === "EMERGENCY" ? "Emergency" : "Urgent"}</Badge> : <Badge tone="outline">Routine</Badge>}
        <Badge tone={c.permissionToEnter ? "ok" : "outline"}>{c.permissionToEnter ? "Permission to enter if out" : "Resident must be home"}</Badge>
        {c.accessNotes && <Badge tone="outline">Access: {c.accessNotes}</Badge>}
      </div>
      {c.viewerRole !== "CONTRACTOR" && c.triageReasons.length > 0 && (
        <ul className="mt-3 space-y-1 text-[13px] text-ink-2">
          {c.triageReasons.map((r, i) => (
            <li key={i} className="flex gap-2">
              <span className="mt-[9px] size-1 shrink-0 rounded-full bg-faint" aria-hidden />
              <span>{r.replace(/^Relay's (voice )?assistant: /, "")}</span>
            </li>
          ))}
        </ul>
      )}
      {reading && (
        <div className="mt-4 grid gap-4 sm:grid-cols-3" data-testid="reading">
          {c.observations.length > 0 && <Facts title="Said by the resident" items={c.observations} />}
          {c.assumptions.length > 0 && <Facts title="Assumed, not confirmed" items={c.assumptions} className="text-ink-2 italic" />}
          {c.openQuestions.length > 0 && <Facts title="Still unknown" items={c.openQuestions} className="text-warn" />}
        </div>
      )}
      {c.answers.length > 0 && (
        <dl className="mt-4 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          {c.answers.map((a) => (
            <div key={a.key} className="flex justify-between gap-3 border-b border-line pb-1.5">
              <dt className="text-muted">{a.question.replace(/\?$/, "")}</dt>
              <dd className={a.safety && a.answer === "Yes" ? "font-semibold text-danger" : "font-medium"}>{a.answer}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

const Facts = ({ title, items, className }: { title: string; items: string[]; className?: string }) => (
  <div>
    <p className="eyebrow">{title}</p>
    <ul className={cn("mt-1 space-y-0.5 text-sm", className)}>
      {items.map((o, i) => (
        <li key={i}>{o}</li>
      ))}
    </ul>
  </div>
);

/** Both parts in one card (residents and contractors). */
export function IssuePanel({ c }: { c: CaseDetail }) {
  return (
    <Panel className="divide-y divide-line">
      <ReportedWords c={c} className="p-4 sm:p-5" />
      <RelayReading c={c} className="p-4 sm:p-5" />
    </Panel>
  );
}
