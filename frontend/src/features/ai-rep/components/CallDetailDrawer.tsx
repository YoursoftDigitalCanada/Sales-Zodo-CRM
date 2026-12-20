import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Chip, Drawer } from "@/components/planora/tpl/ui";
import { TplAlert, TplLoading } from "@/pages/workspace-tpl/parts";
import { aiRepApi } from "../services/ai-rep-service";
import { callResultLabel, callResultTone, clockText, durationText, errorText, errorTextAsync, isCallOpen } from "../ai-rep-format";
import "../ai-rep.css";

const whenText = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";

/** The recording, loaded only when asked for (it can be several megabytes), through the CRM. */
function RecordingPlayer({ callId }: { callId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [message, setMessage] = useState("");

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => { setUrl(null); setState("idle"); }, [callId]);

  const load = async () => {
    setState("loading");
    try {
      const blob = await aiRepApi.recording(callId);
      setUrl(URL.createObjectURL(blob));
      setState("idle");
    } catch (error) {
      setMessage(await errorTextAsync(error));
      setState("error");
    }
  };

  if (url) return <audio className="ai-rep-audio" controls autoPlay src={url} aria-label="Call recording" />;
  return (
    <div className="ai-rep-audio-load">
      <button type="button" className="btn outline sm" onClick={() => void load()} disabled={state === "loading"}>
        {state === "loading" ? "Loading the recording…" : "Play the recording"}
      </button>
      {state === "error" ? <small role="alert">The recording could not be loaded. {message}</small> : null}
    </div>
  );
}

/** Summary, transcript and recording of one call. Used on the lead page and on the Calls page. */
export function CallDetailDrawer({ callId, onClose }: { callId: string | null; onClose: () => void }) {
  // Keep showing the last call while the drawer plays its closing animation, instead of
  // flashing "Could not load this call." when callId turns null.
  const [shownId, setShownId] = useState<string | null>(callId);
  useEffect(() => { if (callId) setShownId(callId); }, [callId]);
  const activeId = callId ?? shownId;
  const query = useQuery({
    queryKey: ["ai-rep", "call", activeId],
    queryFn: () => aiRepApi.call(activeId as string),
    enabled: Boolean(activeId),
    retry: false,
    refetchInterval: (q) => (callId && q.state.data && isCallOpen(q.state.data) ? 15_000 : false),
  });
  const call = query.data;

  return (
    <Drawer open={Boolean(callId)} onClose={onClose} title="AI call" width={520}>
      {!activeId ? null : query.isLoading ? (
        <TplLoading label="Loading the call…" />
      ) : query.isError || !call ? (
        <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void query.refetch()}>Try again</button>}>
          Could not load this call. {errorText(query.error)}
        </TplAlert>
      ) : (
        <div className="ai-rep-call-detail">
          <div className="ai-rep-call-chips">
            <Chip tone={callResultTone(call)}>{callResultLabel(call)}</Chip>
            <Chip tone="muted">{durationText(call.durationSeconds)}</Chip>
            <small>{whenText(call.startedAt)}</small>
          </div>

          {isCallOpen(call) ? (
            <TplAlert tone="accent">
              {call.status === "DIALING" ? "The call is in progress. This page updates when it ends." : "The call has ended. The summary and transcript are being prepared."}
            </TplAlert>
          ) : null}

          {call.summary ? (
            <section>
              <h4>Summary</h4>
              <p>{call.summary}</p>
            </section>
          ) : null}
          {call.nextAction ? (
            <section>
              <h4>Suggested next step</h4>
              <p>{call.nextAction}</p>
            </section>
          ) : null}
          {call.callbackAt ? (
            <section>
              <h4>Asked to be called back</h4>
              <p>{whenText(call.callbackAt)}</p>
            </section>
          ) : null}

          <section>
            <h4>Recording</h4>
            {call.hasRecording ? <RecordingPlayer callId={call.id} /> : <p className="lp-muted">{isCallOpen(call) ? "Available after the call." : "There is no recording for this call."}</p>}
          </section>

          <section>
            <h4>Transcript</h4>
            {call.transcriptShortened ? <p className="lp-muted" role="status">Transcript shortened: this call was longer than the CRM stores.</p> : null}
            {call.transcript && call.transcript.length ? (
              <ol className="ai-rep-transcript">
                {call.transcript.map((line, index) => (
                  <li key={index} className={line.speaker === "lead" ? "lead" : "agent"}>
                    <strong>{line.speaker === "lead" ? "Lead" : "AI"}{typeof line.at === "number" ? <small> {clockText(line.at)}</small> : null}</strong>
                    <span>{line.text}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="lp-muted">{isCallOpen(call) ? "The transcript appears when the call has ended." : "There is no transcript for this call."}</p>
            )}
          </section>
        </div>
      )}
    </Drawer>
  );
}
