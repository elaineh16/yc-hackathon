// Voice intake with the ElevenLabs agent. The browser gets a short-lived token from our server (the API key stays
// there). The agent files the report through a client tool, which calls our authenticated submitVoiceReport action
// as the signed-in resident, so the report goes through exactly the same checks as every other channel.
//
// The call itself runs between this browser and ElevenLabs, so the browser also forwards it to Relay as it happens
// (recordVoiceEvent: connected, each line of the transcript, ended). That keeps what the resident said even if the
// call drops before the agent files anything, and puts it under the same safety net as a chat: a possible emergency
// in the resident's words is filed at once by Relay's rules, and a call that ends with nothing filed goes to a person.
import { ConversationProvider, useConversation } from "@elevenlabs/react";
import { CheckCircle2, Loader2, Mic, PhoneOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { recordVoiceEvent, startVoiceIntake, submitVoiceReport } from "wasp/client/operations";
import { errorText, requestId } from "../../lib";
import { cn, Notice, Panel } from "../../ui";

type Line = { role: "user" | "agent"; text: string };
type Filed = { caseId: string; message: string };
const clean = (s: string) => s.replace(/\[[^\]\n]{1,24}\]\s*/g, "").replace(/\s+/g, " ").trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function VoiceIntake({ unitId }: { unitId: string }) {
  return (
    <ConversationProvider>
      <Voice unitId={unitId} />
    </ConversationProvider>
  );
}

function Voice({ unitId }: { unitId: string }) {
  const navigate = useNavigate();
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [filed, setFiled] = useState<Filed | null>(null);
  const [passed, setPassed] = useState(false);
  // One id per report: the call's record in Relay, and the request id its submit_report sends, so whoever files first
  // (the agent or the safety rules) there is one case. A call that ended with nothing filed keeps the id, so calling
  // back continues the same report; after a filing, the next call is a new report.
  const attempt = useRef(requestId());
  const filedRef = useRef(false);
  // Everything sent to Relay about the call goes one at a time, in order: a line is recorded before the next, and the
  // end of the call is never processed before a filing the agent asked for just before it.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const serial = <T,>(task: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(task, task);
    queue.current = next.catch(() => undefined);
    return next;
  };
  const markFiled = (f: Filed) => {
    filedRef.current = true;
    setPassed(false);
    setFiled((prev) => prev ?? f);
  };
  const record = (kind: "connected" | "resident" | "relay" | "ended", extra: { text?: string; callId?: string } = {}) => {
    const attemptId = attempt.current;
    void serial(async () => {
      for (let i = 0; i < 3; i++) {
        try {
          const r = await recordVoiceEvent({ unitId, attemptId, kind, ...extra });
          if (r.filed) markFiled({ caseId: r.filed.caseId, message: r.filed.message });
          else if (kind === "ended" && r.passed) setPassed(true);
          return;
        } catch (e) {
          if (i === 2) console.warn("[voice] Relay did not record this part of the call:", errorText(e));
          else await wait(800 * (i + 1));
        }
      }
    });
  };

  const conversation = useConversation({
    onConnect: ({ conversationId }: { conversationId: string }) => record("connected", { callId: conversationId }),
    onDisconnect: () => record("ended"),
    onError: (m: string) => setError(m || "The voice connection failed."),
    onMessage: (m: { message: string; role?: "user" | "agent"; source?: "user" | "ai" }) => {
      const text = clean(m.message ?? "");
      if (!text || /^[.\s…]+$/.test(text)) return;
      const role = m.role ?? (m.source === "ai" ? "agent" : "user");
      setLines((p) => [...p, { role, text }]);
      record(role === "user" ? "resident" : "relay", { text });
    },
    clientTools: {
      // Called by the voice agent. The server decides whether the report is saved; its message is what the agent says.
      submit_report: (params: Record<string, unknown>) =>
        serial(async () => {
          try {
            const r = await submitVoiceReport({ ...params, unitId, clientRequestId: attempt.current });
            markFiled({ caseId: r.caseId, message: r.message });
            return `ok: true. ${r.message}`;
          } catch (e) {
            return `ok: false. The report was NOT saved: ${errorText(e)} Tell the resident it was not saved and suggest the form.`;
          }
        }),
    },
  });
  const status = preparing ? "connecting" : conversation.status;
  const live = status === "connected";

  async function start() {
    setError(null);
    setPassed(false);
    if (filedRef.current) {
      attempt.current = requestId();
      filedRef.current = false;
      setFiled(null);
      setLines([]);
    }
    setPreparing(true);
    try {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        s.getTracks().forEach((t) => t.stop());
      } catch {
        setError("Relay needs your microphone. Allow microphone access, or use the chat or form instead.");
        return;
      }
      const cred = await startVoiceIntake({ unitId });
      if (!cred.conversationToken) throw new Error("No voice session was issued.");
      conversation.startSession({ conversationToken: cred.conversationToken, connectionType: "webrtc", dynamicVariables: cred.dynamicVariables });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPreparing(false);
    }
  }

  // Keep the newest line in view as the call goes on: in the transcript, and on a small screen, on the page too.
  const log = useRef<HTMLDivElement>(null);
  const tail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
    tail.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [lines.length, filed]);
  const statusText = live ? (conversation.isSpeaking ? "Relay is speaking" : "Listening") : status === "connecting" ? "Connecting" : filed ? "Report filed" : "Not connected";
  return (
    <Panel className="overflow-hidden">
      <div className={cn("flex flex-col items-center px-6 text-center", live ? "pt-5 pb-4 sm:pt-8 sm:pb-6" : "pt-8 pb-6")}>
        <div className="relative grid size-28 place-items-center">
          {live && <span className={cn("absolute inset-2 rounded-full animate-listen", conversation.isSpeaking ? "bg-ai/25" : "bg-move/30")} aria-hidden />}
          {live ? (
            <button
              onClick={() => conversation.endSession()}
              aria-label="End call"
              className="relative grid size-20 place-items-center rounded-full bg-danger text-white shadow-float transition-transform hover:scale-[1.03] active:scale-95 [&_svg]:size-7"
            >
              <PhoneOff />
            </button>
          ) : (
            <button
              onClick={start}
              disabled={status === "connecting"}
              aria-label={passed && !filed ? "Call again" : "Start talking"}
              aria-busy={status === "connecting" || undefined}
              className="relative grid size-20 place-items-center rounded-full bg-move text-white shadow-float transition-transform hover:scale-[1.03] active:scale-95 disabled:opacity-70 [&_svg]:size-7"
            >
              {status === "connecting" ? <Loader2 className="animate-spin" /> : <Mic />}
            </button>
          )}
        </div>
        <p className="mt-3 text-[15px] font-semibold" aria-live="polite">
          {live ? statusText : status === "connecting" ? "Connecting…" : passed && !filed ? "Call again" : filed ? "Report filed" : "Start talking"}
        </p>
        <p className={cn("mt-1 max-w-sm text-sm text-muted", live && "hidden sm:block")}>
          {live
            ? "Speak naturally. Relay asks what it needs, reads the details back, and files the report when you confirm."
            : "Describe the problem in your own words. Relay asks what it needs, reads it back, and files it with your property manager."}
        </p>
        <span className="sr-only">{statusText}</span>
      </div>
      {(lines.length > 0 || error || filed || passed) && (
        <div ref={tail} className="scroll-mb-4 space-y-3 border-t border-line bg-paper/60 px-4 py-4 sm:px-5">
          <div ref={log} className="max-h-[38dvh] space-y-2.5 overflow-y-auto sm:max-h-[46dvh]" aria-live="polite" data-testid="voice-transcript">
            {lines.map((l, i) => (
              <p
                key={i}
                className={cn(
                  "max-w-[85%] animate-rise rounded-2xl px-3.5 py-2.5 text-[15px] leading-relaxed",
                  l.role === "user" ? "ml-auto rounded-br-md bg-ink text-white" : "rounded-bl-md border border-line bg-surface text-ink",
                )}
              >
                {l.text}
              </p>
            ))}
          </div>
          {error && <Notice tone="danger">{error}</Notice>}
          {filed && (
            <Notice tone="ok" icon={<CheckCircle2 />}>
              {filed.message}{" "}
              <button className="font-medium underline underline-offset-2" onClick={() => navigate(`/my/cases/${filed.caseId}`)}>
                Follow it
              </button>
            </Notice>
          )}
          {passed && !filed && !live && (
            <Notice tone="warn">
              The call ended before a report was filed. What you said is saved, and it has been passed to your property manager so a person reads it. You can call again, or use the chat or the form.
            </Notice>
          )}
        </div>
      )}
    </Panel>
  );
}
