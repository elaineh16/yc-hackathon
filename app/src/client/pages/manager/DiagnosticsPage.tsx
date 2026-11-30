// Diagnostics (managers): how Relay's automation is behaving, kept out of the day-to-day screens. The model and its
// availability, the coordinator's recent reviews as recorded, what happened to AI suggestions, email delivery, and
// acknowledgements past their deadline. Everything is counted from the database.
import { AlarmClock, Bot, Mail, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { getAiStatus, getCommandCenter, useQuery } from "wasp/client/operations";
import type { CommandCenter } from "../../../shared/views";
import { Provenance, Ref } from "../../components/provenance";
import { PageTitle, Shell } from "../../components/shell";
import { clock, dueIn, when } from "../../lib";
import { Badge, Panel, PanelHeader, Spinner } from "../../ui";

export function DiagnosticsPage() {
  return <Shell role="MANAGER" wide>{() => <Diagnostics />}</Shell>;
}

const Num = ({ children, tone }: { children: ReactNode; tone?: "danger" }) => <span className={tone === "danger" ? "font-mono font-medium text-danger tnum" : "font-mono font-medium text-ink tnum"}>{children}</span>;
const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm sm:px-5">
    <dt className="text-muted">{label}</dt>
    <dd className="text-right text-ink-2">{children}</dd>
  </div>
);

function Diagnostics() {
  const { data: d, isLoading } = useQuery(getCommandCenter, undefined, { refetchInterval: 10000 });
  const { data: ai } = useQuery(getAiStatus, undefined, { refetchInterval: 30000 });
  if (isLoading || !d) return <Spinner />;
  const m = d.metrics;
  const e = m.emailsLast24h;
  return (
    <>
      <PageTitle eyebrow="Admin" title="Diagnostics" action={<p className="text-xs text-faint">Counted from the database at {clock(d.generatedAt)}</p>}>
        How Relay's automation is behaving. Day-to-day work happens in the command center and on each case.
      </PageTitle>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <PanelHeader title={<span className="flex items-center gap-2"><Bot className="size-4 text-ai" /> Relay AI</span>}>The model proposes through tools; deterministic policy decides what runs.</PanelHeader>
          <dl className="divide-y divide-line">
            <Line label="Status">{ai ? ai.available ? <Badge tone="ok">Available</Badge> : <Badge tone="warn">Unavailable: {ai.reason}</Badge> : "…"}</Line>
            <Line label="Model">{ai?.available ? <span className="font-mono text-[13px]">{ai.model}</span> : "–"}</Line>
            <Line label="Coordinator reviews, 24 h">
              <Num>{m.coordinatorRunsLast24h}</Num>
              {m.coordinatorFailedLast24h ? <>, <Num tone="danger">{m.coordinatorFailedLast24h}</Num> failed</> : ", none failed"}
            </Line>
            <Line label="AI suggestions, 30 days">
              <Num>{m.aiProposalsLast30}</Num> made, <Num>{m.aiAcceptedLast30}</Num> carried out, <Num>{m.aiRejectedLast30}</Num> rejected
            </Line>
          </dl>
        </Panel>
        <Panel>
          <PanelHeader title={<span className="flex items-center gap-2"><Mail className="size-4 text-muted" /> Email, last 24 hours</span>}>In-app notifications always work. Email is optional and worded only as strongly as the mail server can prove.</PanelHeader>
          <dl className="divide-y divide-line">
            <Line label="Accepted by a mail server"><Num>{e.accepted}</Num></Line>
            <Line label="Captured (test server, not delivered)"><Num>{e.captured}</Num></Line>
            <Line label="Not sent (no address or opted out)"><Num>{e.skipped}</Num></Line>
            <Line label="Queued"><Num>{e.pending}</Num></Line>
            <Line label="Failed"><Num tone={e.failed ? "danger" : undefined}>{e.failed}</Num></Line>
          </dl>
        </Panel>
        <AiReviews d={d} />
        <Panel>
          <PanelHeader title={<span className="flex items-center gap-2"><AlarmClock className="size-4 text-muted" /> Overdue acknowledgements</span>}>People asked to act or acknowledge by a deadline that has passed.</PanelHeader>
          {d.overdueAcks.length === 0 ? (
            <p className="px-5 py-5 text-sm text-muted">Nobody is overdue.</p>
          ) : (
            <ul className="divide-y divide-line">
              {d.overdueAcks.map((n) => (
                <li key={n.id}>
                  <Link to={n.caseId ? `/ops/cases/${n.caseId}` : "/ops"} className="block px-4 py-2.5 hover:bg-sunk/60 sm:px-5">
                    <p className="flex flex-wrap items-center gap-2 text-xs">
                      {n.caseRef && <Ref>{n.caseRef}</Ref>}
                      <span className="font-medium text-ink-2">{n.recipient}</span>
                      <Badge tone="outline">{n.role.toLowerCase()}</Badge>
                      <span className="ml-auto text-danger">{dueIn(n.dueAt)?.text}</span>
                    </p>
                    <p className="mt-0.5 line-clamp-1 text-sm">{n.title}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

/** Consecutive reviews skipped for the same reason are shown once, with the cases they covered. */
function groupRuns(runs: CommandCenter["aiRuns"]) {
  const out: (CommandCenter["aiRuns"][number] & { refs: string[] })[] = [];
  for (const r of runs) {
    const last = out.at(-1);
    if (last && r.status === "SKIPPED" && last.status === "SKIPPED" && last.summary === r.summary) last.refs.push(r.caseRef);
    else out.push({ ...r, refs: [r.caseRef] });
  }
  return out;
}

function AiReviews({ d }: { d: CommandCenter }) {
  const runs = groupRuns(d.aiRuns);
  return (
    <Panel className="lg:col-span-2">
      <PanelHeader title={<span className="flex items-center gap-2"><Sparkles className="size-4 text-ai" /> Coordinator reviews, last 24 hours</span>}>What woke Relay AI on each case and what it did, as recorded. Each case shows every tool call under "Technical details".</PanelHeader>
      {d.aiRuns.length === 0 ? (
        <p className="px-5 py-5 text-sm text-muted">No reviews in the last 24 hours.</p>
      ) : (
        <ul className="divide-y divide-line">
          {runs.map((r) => (
            <li key={r.id}>
              <Link to={`/ops/cases/${r.caseId}`} className="block px-4 py-2.5 hover:bg-sunk/60 sm:px-5">
                <p className="flex flex-wrap items-center gap-2 text-xs">
                  <Ref>{r.refs.length > 1 ? `${r.refs.length} cases (${r.refs.slice(0, 3).join(", ")}${r.refs.length > 3 ? ", …" : ""})` : r.caseRef}</Ref>
                  <Provenance kind={r.status === "SUCCEEDED" ? "ai-action" : r.status === "RUNNING" ? "waiting" : r.status === "SKIPPED" ? "skipped" : "failed"} label={r.status === "SUCCEEDED" ? "Reviewed" : r.status.toLowerCase()} />
                  <span className="text-faint">after {r.trigger.toLowerCase().replace(/_/g, " ")}</span>
                  <span className="ml-auto text-faint">
                    {r.durationMs ? `${Math.round(r.durationMs / 1000)} s · ` : ""}
                    {when(r.at)}
                  </span>
                </p>
                <p className="mt-1 line-clamp-2 text-[13px] text-ink-2">{r.summary}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
