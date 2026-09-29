type RecordingChunk = { events?: Array<{ type?: number; data?: { node?: unknown } }> };

export function getReplayUnavailableState(options: {
  chunks?: RecordingChunk[];
  status?: string;
  isLoading: boolean;
  isError: boolean;
}) {
  if (options.isLoading) {
    return { title: "Loading replay", message: "Loading recorded page events." };
  }
  if (options.isError) {
    return { title: "Could not load replay", message: "The recording could not be loaded. Try again." };
  }

  const chunks = options.chunks || [];
  if (chunks.length === 0) {
    return options.status === "RECORDING"
      ? { title: "Waiting for recording", message: "The visitor session is still active. Try again shortly." }
      : { title: "No replay captured", message: "No page snapshot was saved for this session." };
  }

  const hasSnapshot = chunks.some((chunk) => chunk.events?.some((event) => event.type === 2 && event.data?.node));
  if (!hasSnapshot) {
    return {
      title: "Page snapshot missing",
      message: "The initial page snapshot was not saved. Later events cannot reconstruct this recording; refreshing will not restore it.",
    };
  }

  return options.status === "RECORDING"
    ? { title: "Waiting for more events", message: "The visitor session is still active. Try again shortly." }
    : { title: "Recording too short", message: "The session ended before enough replay events were captured." };
}
