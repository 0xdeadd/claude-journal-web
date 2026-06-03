import { homedir } from "node:os"
import { JOURNAL_ROOT } from "@/lib/paths"
import { countCorrections, initIfNeeded, readCorrections, readRecentEntries } from "@/lib/storage"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  await initIfNeeded()
  const corrections = await readCorrections()
  const entries = await readRecentEntries(10)

  const titleOf = (content: string, name: string) => {
    const m = content.match(/^#\s+(.+)$/m)
    return m ? m[1] : name.replace(/\.md$/, "")
  }

  const home = homedir()
  const displayRoot = JOURNAL_ROOT.startsWith(home) ? JOURNAL_ROOT.replace(home, "~") : JOURNAL_ROOT

  return Response.json({
    journalRoot: displayRoot,
    correctionsCount: countCorrections(corrections),
    // newest first for the sidebar
    entries: entries
      .slice()
      .reverse()
      .map((e) => ({ name: e.name, title: titleOf(e.content, e.name) })),
  })
}
