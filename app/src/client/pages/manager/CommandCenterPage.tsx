// The manager's command center: what needs a person now, first; what is in progress, second; history and system
// health one click away (Diagnostics). Every number is counted from the database on each refresh; nothing is estimated.
import { ArrowUpRight, Building2, ChevronRight, CircleAlert, MessageSquareWarning, Mic, MessageCircle, Sparkles } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Link, useNavigate } from "react-router";
import { closeUnfinishedChat, fileUnfinishedChat, getCommandCenter, useQuery } from "wasp/client/operations";
import { CATEGORY_SHORT, isTrade, TRADE_NOUN } from "../../../shared/domain";
import type { CaseListItem, CommandCenter, UnfinishedChat } from "../../../shared/views";
import { SeverityBadge, StatusBadge } from "../../components/case";
import { eventKind, Provenance, Ref } from "../../components/provenance";
import { Shell } from "../../components/shell";
import { clock, dueIn, TZ, useAction, when } from "../../lib";
import { Badge, Button, cn, Empty, Input, Notice, Panel, PanelHeader, Spinner } from "../../ui";

export function CommandCenterPage() {
  return <Shell role="MANAGER" wide>{(me) => <Command name={me.name.split(" ")[0]} />}</Shell>;
}

const greeting = () => {
  const h = Number(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
};
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" }).format(new Date());
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Stat({ label, value, to, tone }: { label: string; value: number; to: string; tone?: "move" | "danger" }) {
  const hot = value > 0 && tone;
  return (
    <Link
      to={to}
      className={cn(
        "group flex items-center justify-between gap-3 rounded-xl border bg-surface px-4 py-3 shadow-card transition-colors hover:border-line-strong",
        hot === "move" ? "border-[#f3c4a3]" : hot === "danger" ? "border-[#f0c4be]" : "border-line",
      )}
    >
      <span className="text-[13px] text-muted group-hover:text-ink">{label}</span>
      <span className={cn("font-mono text-[22px] leading-none font-medium tnum", hot === "move" ? "text-[#b8460a]" : hot === "danger" ? "text-danger" : "text-ink")}>{value}</span>
    </Link>
  );
}

function Command({ name }: { name: string }) {
  const { data: d, isLoading } = useQuery(getCommandCenter, undefined, { refetchInterval: 5000 });
  if (isLoading || !d) return <Spinner />;
  const c = d.counts;
  const urgent = d.attention.length;
  const yours = c.waitingOnManager;
  const suggestionFor = new Map(d.suggestions.map((s) => [s.caseId, s]));
  const parts = [
    yours ? `${plural(yours, "case")} ${yours === 1 ? "is" : "are"} waiting on you` : null,
    urgent ? `${urgent} ${urgent === 1 ? "needs" : "need"} attention now` : null,
    d.unfinishedChats.length ? `${plural(d.unfinishedChats.length, "unfinished report")} to read` : null,
  ].filter(Boolean);
  const summary = parts.length ? `${parts.join(", ")}.`.replace(/^./, (ch) => ch.toUpperCase()) : "Nothing needs you right now.";
  return (
    <div className="space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <p className="eyebrow mb-1">{today()}</p>
          <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.015em] sm:text-[28px]">
            {greeting()}, {name}
          </h1>
          <p className="mt-1 text-[15px] text-ink-2">{summary}</p>
        </div>
        <p className="text-xs text-faint">Updated {clock(d.generatedAt)}</p>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Your move" value={yours} to="/ops/cases?holder=MANAGER" tone="move" />
        <Stat label="Needs attention" value={urgent} to="/ops/cases?sort=due" tone="danger" />
        <Stat label="With contractors" value={c.waitingOnContractors} to="/ops/cases?holder=CONTRACTOR" />
        <Stat label="With residents" value={c.waitingOnResidents} to="/ops/cases?holder=RESIDENT" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_21rem] xl:items-start">
        <div className="min-w-0 space-y-6">
          {urgent > 0 && (
            <Panel className="border-danger">
              <PanelHeader title={<span className="flex items-center gap-2"><CircleAlert className="size-4 text-danger" /> Needs attention now</span>}>Emergencies, escalations and anything past its deadline, whoever holds it.</PanelHeader>
              <Rows items={d.attention} suggestionFor={suggestionFor} />
            </Panel>
          )}
          {d.unfinishedChats.length > 0 && <UnfinishedChats items={d.unfinishedChats} />}
          <Panel>
            <PanelHeader title="Your move" action={<Link to="/ops/cases?holder=MANAGER" className="flex items-center gap-1 text-xs text-muted hover:text-ink">All <ArrowUpRight className="size-3.5" /></Link>}>
              Cases waiting on a decision from you, most urgent first.
            </PanelHeader>
            {d.humanQueue.length ? (
              <ul className="divide-y divide-line">
                {d.humanQueue.map((q) => (
                  <li key={q.id}>
                    <Row c={q} reason={q.why} suggestion={suggestionFor.get(q.id)} />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="Nothing waiting on you">New reports and decisions appear here.</Empty>
            )}
          </Panel>
          <Panel>
            <PanelHeader title="In progress">Cases moving without you: contractors on the job, residents choosing times or confirming fixes.</PanelHeader>
            <div className="grid divide-y divide-line md:grid-cols-2 md:divide-x md:divide-y-0">
              <InProgress title="With contractors" items={d.waitingOnContractors} />
              <InProgress title="With residents" items={d.waitingOnResidents} />
            </div>
          </Panel>
        </div>

        <aside className="min-w-0 space-y-6">
          {d.suggestions.length > 0 && (
            <Panel>
              <PanelHeader title={<span className="flex items-center gap-2"><Sparkles className="size-4 text-ai" /> Relay suggests</span>}>Proposals waiting for you. Nothing here has happened yet.</PanelHeader>
              <ul className="divide-y divide-line">
                {d.suggestions.slice(0, 5).map((s) => (
                  <li key={s.id}>
                    <Link to={`/ops/cases/${s.caseId}`} className="block px-4 py-3 hover:bg-sunk/60 sm:px-5">
                      <p className="text-sm font-medium">{s.summary}</p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                        <Ref>{s.caseRef}</Ref> {s.caseTitle}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <DiscoveryQueue d={d} />
          <Panel>
            <PanelHeader title="This week" />
            <dl className="divide-y divide-line text-sm">
              <Fact label="Open cases" value={c.open} />
              <Fact label="Resolved in 7 days" value={c.resolvedThisWeek} />
              <Fact label="Median time to resolve (30 days)" value={d.metrics.medianHoursToResolve === null ? "–" : d.metrics.medianHoursToResolve < 1 ? "under 1 h" : d.metrics.medianHoursToResolve < 48 ? `${d.metrics.medianHoursToResolve} h` : `${Math.round(d.metrics.medianHoursToResolve / 24)} days`} />
            </dl>
          </Panel>
          <Panel>
            <PanelHeader title="Recent activity" action={<Link to="/ops/diagnostics" className="flex items-center gap-1 text-xs text-muted hover:text-ink">Diagnostics <ArrowUpRight className="size-3.5" /></Link>} />
            <ul className="divide-y divide-line">
              {d.recent.length === 0 && <li className="px-5 py-5 text-sm text-muted">No activity yet.</li>}
              {d.recent.slice(0, 6).map((e) => (
                <li key={e.id}>
                  <Link to={`/ops/cases/${e.caseId}`} className="block px-4 py-2.5 hover:bg-sunk/60 sm:px-5">
                    <p className="flex items-center gap-1.5 text-xs text-muted">
                      <Ref className="text-ink-2">{e.caseRef}</Ref>
                      <span className="truncate">{e.actorName}</span>
                      {eventKind(e) === "ai-proposal" && <Sparkles className="size-3 shrink-0 text-ai" aria-label="Relay AI suggestion" />}
                      <span className="ml-auto shrink-0 text-faint">{when(e.at)}</span>
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-2">{e.message}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </aside>
      </div>
    </div>
  );
}

const Fact = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
    <dt className="text-muted">{label}</dt>
    <dd className="font-mono text-[15px] font-medium tnum">{value}</dd>
  </div>
);

function InProgress({ title, items }: { title: string; items: CaseListItem[] }) {
  return (
    <section className="min-w-0">
      <h3 className="px-4 pt-3.5 text-[13px] font-semibold text-ink-2 sm:px-5">
        {title} <span className="font-normal text-faint tnum">{items.length}</span>
      </h3>
      {items.length ? (
        <ul className="py-1.5">
          {items.slice(0, 6).map((c) => (
            <li key={c.id}>
              <Link to={`/ops/cases/${c.id}`} className="block px-4 py-2 hover:bg-sunk/60 sm:px-5">
                <p className="truncate text-sm font-medium">{c.title}</p>
                <p className="truncate text-xs text-muted">
                  <span className="font-mono">{c.ref}</span> · {c.nextAction}
                </p>
              </Link>
            </li>
          ))}
          {items.length > 6 && <li className="px-4 py-2 text-xs text-muted sm:px-5">and {items.length - 6} more</li>}
        </ul>
      ) : (
        <p className="px-4 py-3 pb-4 text-sm text-faint sm:px-5">None</p>
      )}
    </section>
  );
}

const BAR: Record<CaseListItem["severity"], string> = { EMERGENCY: "bg-danger", URGENT: "bg-[#e0a34a]", ROUTINE: "bg-line-strong" };

function Row({ c, reason, suggestion }: { c: CaseListItem; reason?: string; suggestion?: CommandCenter["suggestions"][number] }) {
  const due = dueIn(c.nextActionDueAt);
  return (
    <Link to={`/ops/cases/${c.id}`} className="group relative flex items-center gap-4 px-4 py-3.5 hover:bg-sunk/60 sm:px-5">
      <span className={cn("absolute top-3 bottom-3 left-0 w-[3px] rounded-r", BAR[c.severity])} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">{c.title}</span>
          {c.severity !== "ROUTINE" && <SeverityBadge severity={c.severity} />}
        </p>
        <p className="mt-0.5 text-[13px] text-muted">
          <span className="font-mono text-[12px]">{c.ref}</span> · {c.propertyName}, unit {c.unitLabel}
        </p>
        <p className="mt-1 text-[13px] text-ink-2">{reason ?? `Next: ${c.nextAction.toLowerCase()}`}</p>
        {suggestion && (
          <p className="mt-1 flex items-center gap-1.5 text-[13px] text-ai">
            <Sparkles className="size-3.5 shrink-0" /> {suggestion.summary}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <span className={cn("text-xs whitespace-nowrap", due?.overdue ? "font-medium text-danger" : "text-muted")}>{due ? due.text : when(c.statusChangedAt)}</span>
        <span className="hidden sm:block">
          <StatusBadge status={c.status} category={c.category} />
        </span>
      </div>
      <ChevronRight className="size-4 shrink-0 text-faint group-hover:text-ink" aria-hidden />
    </Link>
  );
}

function Rows({ items, suggestionFor }: { items: CaseListItem[]; suggestionFor: Map<string, CommandCenter["suggestions"][number]> }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((c) => (
        <li key={c.id}>
          <Row c={c} suggestion={suggestionFor.get(c.id)} />
        </li>
      ))}
    </ul>
  );
}

/** Kept for other pages that list cases in the same style. */
export function CaseRows({ items }: { items: CaseListItem[] }): ReactNode {
  return <Rows items={items} suggestionFor={new Map()} />;
}

function DiscoveryQueue({ d }: { d: CommandCenter }) {
  if (d.discovery.searches.length === 0 && d.discovery.toReview.length === 0) return null;
  const label = (s: string) => ({ AWAITING_MANAGER: "Needs your approval", QUEUED: "Queued", RUNNING: "Searching", FAILED: "Failed", SKIPPED: "Not run" })[s] ?? s;
  return (
    <Panel>
      <PanelHeader title={<span className="flex items-center gap-2"><Building2 className="size-4 text-muted" /> Finding vendors</span>} action={<Link to="/ops/vendors" className="flex items-center gap-1 text-xs text-muted hover:text-ink">Vendors <ArrowUpRight className="size-3.5" /></Link>}>
        Trades with no approved vendor. Found businesses are never contacted until you verify and approve one.
      </PanelHeader>
      <ul className="divide-y divide-line">
        {d.discovery.searches.map((s) => (
          <li key={s.id}>
            <Link to={s.caseId ? `/ops/cases/${s.caseId}#discovery` : "/ops/vendors"} className="block px-4 py-2.5 hover:bg-sunk/60 sm:px-5">
              <p className="flex flex-wrap items-center gap-2 text-xs">
                {s.caseRef && <Ref>{s.caseRef}</Ref>}
                <Provenance kind={s.status === "FAILED" ? "failed" : s.status === "SKIPPED" ? "skipped" : "waiting"} label={label(s.status)} />
                <span className="ml-auto text-faint">{when(s.at)}</span>
              </p>
              <p className="mt-1 text-[13px]">
                {isTrade(s.trade) ? TRADE_NOUN[s.trade] : CATEGORY_SHORT[s.trade]} for {s.caseTitle}
              </p>
              {s.error && <p className="mt-0.5 line-clamp-1 text-xs text-danger">{s.error}</p>}
            </Link>
          </li>
        ))}
        {d.discovery.toReview.map((g) => (
          <li key={`${g.trade}-${g.status}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px] sm:px-5">
            <span>
              {g.count} {isTrade(g.trade) ? TRADE_NOUN[g.trade] : CATEGORY_SHORT[g.trade]}
              {g.count === 1 ? "" : "s"} {g.status === "VERIFIED" ? "verified, ready to approve" : g.status === "SHORTLISTED" ? "shortlisted" : "to review"}
            </span>
            <Link to="/ops/vendors" className="text-xs text-muted hover:text-ink">
              Review
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** The intake safety net: chats and calls the assistant did not finish. A person files each one as a case, or closes it. */
function UnfinishedChats({ items }: { items: UnfinishedChat[] }) {
  return (
    <Panel className="border-[#f3d19c]" data-testid="unfinished-chats">
      <PanelHeader title={<span className="flex items-center gap-2"><MessageSquareWarning className="size-4 text-warn" /> Unfinished reports</span>}>
        A resident told Relay about a problem, by chat or on a call, but nothing was filed. Read what they said, then file it or close it.
      </PanelHeader>
      <ul className="divide-y divide-line">
        {items.map((c) => (
          <li key={c.id}>
            <UnfinishedRow c={c} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function UnfinishedRow({ c }: { c: UnfinishedChat }) {
  const a = useAction();
  const navigate = useNavigate();
  const [closing, setClosing] = useState(false);
  const [note, setNote] = useState("");
  return (
    <div className="px-4 py-4 sm:px-5">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{c.residentName}</span>
        <span className="text-muted">
          {c.propertyName}, unit {c.unitLabel}
        </span>
        <Badge tone="outline">
          {c.channel === "VOICE" ? <Mic /> : <MessageCircle />} {c.channel === "VOICE" ? "Voice call" : "Chat"}
        </Badge>
        {c.urgent && <Badge tone="danger">Urgent by the safety rules</Badge>}
        <span className="ml-auto text-xs text-faint">{when(c.since)}</span>
      </p>
      <p className="mt-1 text-xs text-muted">{c.reasonText}</p>
      <blockquote className="mt-2 line-clamp-4 border-l-2 border-line-strong pl-3 text-sm whitespace-pre-line text-ink">{c.words}</blockquote>
      {a.error && <Notice tone="danger" className="mt-2">{a.error}</Notice>}
      {closing ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Input className="min-w-0 flex-1 basis-64" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why no report is needed (for example: called them, it's a duplicate)" aria-label="Why no report is needed" />
          <Button size="sm" variant="outline" disabled={note.trim().length < 3} busy={a.busy === "close"} onClick={() => a.run("close", () => closeUnfinishedChat({ conversationId: c.id, note }))}>
            Close it
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setClosing(false)}>
            Cancel
          </Button>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="move"
            busy={a.busy === "file"}
            onClick={async () => {
              const r = await a.run("file", () => fileUnfinishedChat({ conversationId: c.id }));
              if (r?.caseId) navigate(`/ops/cases/${r.caseId}`);
            }}
          >
            File it as a case
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setClosing(true)}>
            Close without a case
          </Button>
        </div>
      )}
    </div>
  );
}
