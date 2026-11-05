// Parses ComfyUI WebSocket messages for one prompt. Binary frames (live previews) are ignored.

export type PromptEvent =
  | { type: "started" }
  | { type: "progress"; value: number; max: number; node?: string }
  /** A node started running (no progress of its own yet). */
  | { type: "node"; node: string }
  | { type: "finished" }
  | { type: "failed"; message: string }
  | { type: "interrupted" };

type Message = { type?: string; data?: Record<string, unknown> };

export function parseComfyMessage(raw: unknown, promptId: string): PromptEvent | null {
  if (typeof raw !== "string") return null;
  let msg: Message;
  try {
    msg = JSON.parse(raw) as Message;
  } catch {
    return null;
  }
  const data = msg.data;
  if (!data || data.prompt_id !== promptId) return null;

  switch (msg.type) {
    case "execution_start":
      return { type: "started" };
    case "progress":
      return {
        type: "progress",
        value: Number(data.value),
        max: Number(data.max),
        ...(typeof data.node === "string" ? { node: data.node } : {}),
      };
    case "execution_success":
      return { type: "finished" };
    case "executing":
      // node === null marks the end of the prompt; the caller confirms the outcome in /history.
      if (data.node === null) return { type: "finished" };
      return typeof data.node === "string" ? { type: "node", node: data.node } : null;
    case "execution_error":
      return {
        type: "failed",
        message: `${String(data.node_type ?? "node")}: ${String(data.exception_message ?? "unknown error")}`,
      };
    case "execution_interrupted":
      return { type: "interrupted" };
    default:
      return null;
  }
}
