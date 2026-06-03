import { streamChat } from "@/lib/agent"
import type { Mode } from "@/lib/prompts"
import { isSameOrigin } from "@/lib/origin"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const MAX_PROMPT = 50_000

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return new Response("forbidden", { status: 403 })

  let body: { prompt?: string; mode?: string; resume?: string }
  try {
    body = await req.json()
  } catch {
    return new Response("invalid json", { status: 400 })
  }

  const prompt = body.prompt
  if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
    return new Response("missing prompt", { status: 400 })
  }
  if (prompt.length > MAX_PROMPT) {
    return new Response("prompt too long", { status: 413 })
  }
  const mode: Mode = body.mode === "therapy" ? "therapy" : "journal"
  const resume = typeof body.resume === "string" ? body.resume : undefined

  const encoder = new TextEncoder()
  const ac = new AbortController()
  // Client navigated away or canceled before streaming starts.
  req.signal.addEventListener("abort", () => ac.abort(), { once: true })

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"))
      try {
        for await (const ev of streamChat({ prompt, mode, resume, signal: ac.signal })) {
          send(ev)
        }
      } catch (e) {
        if (!ac.signal.aborted) {
          send({ type: "error", message: e instanceof Error ? e.message : String(e) })
        }
      } finally {
        controller.close()
      }
    },
    // Fires when the client disconnects mid-stream; kills the SDK subprocess.
    cancel() {
      ac.abort()
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  })
}
