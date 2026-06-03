import { writeEntry } from "@/lib/storage"
import { isSameOrigin } from "@/lib/origin"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return new Response("forbidden", { status: 403 })

  let body: { title?: string; body?: string }
  try {
    body = await req.json()
  } catch {
    return new Response("invalid json", { status: 400 })
  }
  if (!body.title?.trim() || !body.body?.trim()) {
    return new Response("missing title or body", { status: 400 })
  }
  if (body.title.length > 200 || body.body.length > 100_000) {
    return new Response("too long", { status: 413 })
  }
  const result = await writeEntry(body.title, body.body)
  return Response.json({ ok: true, ...result })
}
