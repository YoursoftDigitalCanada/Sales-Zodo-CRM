import { getAccessToken } from "@/features/auth/lib/auth-storage";
import { buildApiUrl } from "@/services/api/config";
import { queryClient, sharedKeys } from "@/lib/query-client";

/**
 * One Server-Sent Events stream (GET /live/stream) per visible tab. The server
 * sends only a topic ("emails", "chat", ...) when something changes; listeners
 * refresh just that piece. Hidden tabs close the stream (browsers allow only a
 * few open connections per site) and catch up when shown again.
 */
export type LiveTopic = "notifications" | "chat" | "emails" | "tasks" | "tickets" | "leave" | "leads" | "access";

export const LIVE_EVENT = "zodo:live";

let controller: AbortController | null = null;
let reconnectTimer: number | null = null;
let retryDelay = 2000;
let connected = false;
let users = 0;
const pendingTopics = new Set<LiveTopic>();
let flushTimer: number | null = null;

export const isLiveConnected = () => connected;

/** Subscribe to change signals for one or more topics. */
export function onLiveChange(topics: LiveTopic[], handler: (topic: LiveTopic) => void): () => void {
  const listener = (event: Event) => {
    const topic = (event as CustomEvent<{ topic: LiveTopic }>).detail?.topic;
    if (topic && topics.includes(topic)) handler(topic);
  };
  window.addEventListener(LIVE_EVENT, listener);
  return () => window.removeEventListener(LIVE_EVENT, listener);
}

function announce(topic: LiveTopic) {
  pendingTopics.add(topic);
  if (flushTimer) return;
  // A burst of signals becomes one refresh per topic.
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    const topics = [...pendingTopics];
    pendingTopics.clear();
    if (topics.some((topic) => topic !== "access")) {
      void queryClient.invalidateQueries({ queryKey: sharedKeys.navBadges });
    }
    if (topics.includes("notifications")) {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      void queryClient.invalidateQueries({ queryKey: sharedKeys.notificationCounts });
    }
    topics.forEach((topic) => window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: { topic } })));
  }, 300);
}

function scheduleReconnect() {
  if (reconnectTimer || users === 0) return;
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    void connect();
  }, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 60_000);
}

async function connect() {
  const token = getAccessToken();
  if (!token || controller || users === 0 || document.visibilityState !== "visible") return;
  const current = new AbortController();
  controller = current;
  try {
    const response = await fetch(buildApiUrl("/live/stream"), {
      headers: { Accept: "text/event-stream", Authorization: `Bearer ${token}` },
      signal: current.signal,
    });
    if (!response.ok || !response.body) throw new Error(`live stream ${response.status}`);
    connected = true;
    retryDelay = 2000;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error("live stream closed");
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split("\n\n");
      buffer = frames.pop() || "";
      for (const frame of frames) {
        if (!frame.includes("event: change")) continue;
        const data = frame.split("\n").find((line) => line.startsWith("data:"));
        try {
          const topic = JSON.parse(data?.slice(5).trim() || "{}").topic as LiveTopic | undefined;
          if (topic) announce(topic);
        } catch {
          /* ignore malformed frame */
        }
      }
    }
  } catch {
    /* falls through to reconnect unless we closed it on purpose */
  } finally {
    connected = false;
    if (controller === current) controller = null;
    if (!current.signal.aborted) scheduleReconnect();
  }
}

function disconnect() {
  controller?.abort();
  controller = null;
  connected = false;
  if (reconnectTimer) window.clearTimeout(reconnectTimer);
  reconnectTimer = null;
}

function onVisibility() {
  if (document.visibilityState === "visible") {
    void connect();
    // Anything that changed while hidden: one catch-up refresh.
    void queryClient.invalidateQueries({ queryKey: sharedKeys.navBadges });
  } else {
    disconnect();
  }
}

/** Start the shared stream (ref-counted). Returns a stop function. */
export function startLiveEvents(): () => void {
  users += 1;
  if (users === 1) {
    document.addEventListener("visibilitychange", onVisibility);
    void connect();
  }
  return () => {
    users = Math.max(0, users - 1);
    if (users === 0) {
      document.removeEventListener("visibilitychange", onVisibility);
      disconnect();
    }
  };
}

/** Sign-in changes (login, logout, workspace switch) restart the stream with the new token. */
export function restartLiveEvents() {
  disconnect();
  retryDelay = 2000;
  void connect();
}
