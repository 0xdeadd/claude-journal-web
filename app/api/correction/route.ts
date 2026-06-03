import { appendCorrection } from "@/lib/storage"
import { isSameOrigin } from "@/lib/origin"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return new Response("forbidden", { status: 403 })

  let body: { correction?: string; reasoning?: string }
  try {
    body = await req.json()
  } catch {
    return new Response("invalid json", { status: 400 })
  }
  if (!body.correction?.trim()) {
    return new Response("missing correction", { status: 400 })
  }
  if (body.correction.length > 10_000 || (body.reasoning?.length ?? 0) > 2_000) {
    return new Response("too long", { status: 413 })
  }
  await appendCorrection(body.correction, body.reasoning)
  return Response.json({ ok: true })
}
