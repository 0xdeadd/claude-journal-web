import { query } from "@anthropic-ai/claude-agent-sdk"
import type { Mode } from "./prompts"
import { buildSystemPrompt } from "./prompts"
import { readCorrections, readRecentEntries } from "./storage"

// Authenticate through the Claude Code subscription, not a pay-as-you-go API key.
// The SDK bills the API account when ANTHROPIC_API_KEY is present, which fails with
// "credit balance too low". Dropping it here makes it use the stored OAuth creds.
delete process.env.ANTHROPIC_API_KEY
delete process.env.ANTHROPIC_AUTH_TOKEN

const MODEL = process.env.CLAUDE_JOURNAL_MODEL ?? "claude-opus-4-8"

// This is a conversation, not an agent. It needs no tools; lock them all out so it
// can never touch the filesystem. Saving entries/corrections goes through the REST
// endpoints driven by explicit user clicks.
const NO_TOOLS = [
  "Bash", "Read", "Edit", "Write", "WebFetch", "WebSearch",
  "Glob", "Grep", "NotebookEdit", "TodoWrite", "Task",
]

export type ChatEvent =
  | { type: "session"; sessionId: string }
  | { type: "delta"; text: string }
  | { type: "done" }
  | { type: "error"; message: string }

export async function* streamChat(opts: {
  prompt: string
  mode: Mode
  resume?: string
  signal?: AbortSignal
}): AsyncGenerator<ChatEvent> {
  const corrections = await readCorrections()
  const entries = await readRecentEntries(10)
  const systemPrompt = buildSystemPrompt(opts.mode, corrections, entries)

  // Abort kills the spawned CLI subprocess when the client disconnects mid-stream.
  const abortController = new AbortController()
  if (opts.signal) {
    if (opts.signal.aborted) abortController.abort()
    else opts.signal.addEventListener("abort", () => abortController.abort(), { once: true })
  }

  const stream = query({
    prompt: opts.prompt,
    options: {
      model: MODEL,
      systemPrompt,
      includePartialMessages: true,
      allowedTools: [],
      disallowedTools: NO_TOOLS,
      abortController,
      ...(opts.resume ? { resume: opts.resume } : {}),
    },
  })

  let emittedSession = false
  let sawDelta = false

  for await (const msg of stream) {
    if (msg.session_id && !emittedSession) {
      emittedSession = true
      yield { type: "session", sessionId: msg.session_id }
    }

    if (msg.type === "stream_event") {
      const ev = msg.event as { type?: string; delta?: { type?: string; text?: string } }
      if (ev?.type === "message_start") {
        sawDelta = false // scope the fallback to each assistant message, not the whole query
      } else if (ev?.type === "content_block_delta" && ev.delta?.type === "text_delta" && ev.delta.text) {
        sawDelta = true
        yield { type: "delta", text: ev.delta.text }
      }
    } else if (msg.type === "assistant") {
      if (msg.error) {
        yield { type: "error", message: msg.error }
      } else if (!sawDelta) {
        // Fallback if partial streaming did not fire: emit the whole block.
        const text = (msg.message.content as Array<{ type: string; text?: string }>)
          .filter((b) => b.type === "text" && typeof b.text === "string")
          .map((b) => b.text as string)
          .join("")
        if (text.trim()) yield { type: "delta", text }
      }
    } else if (msg.type === "result") {
      if (msg.is_error) {
        yield { type: "error", message: "subtype" in msg ? msg.subtype : "error" }
      }
      yield { type: "done" }
      return
    }
  }

  yield { type: "done" }
}
