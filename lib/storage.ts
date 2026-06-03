import { mkdir, readdir, readFile, stat, writeFile, appendFile } from "node:fs/promises"
import { join } from "node:path"
import { CORRECTIONS_FILE, ENTRIES_DIR, JOURNAL_ROOT } from "./paths"

export type Entry = { name: string; content: string }

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "entry"
  )
}

export async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

export async function ensureDirs(): Promise<void> {
  await mkdir(ENTRIES_DIR, { recursive: true })
}

const SEED = `# Corrections

This file is the AI's private notes on how to respond to YOU specifically.
Each correction is a behavioral instruction the AI learned from a past conversation.
You can edit, reorder, or delete corrections at any time. The AI reads this file
at the start of every conversation and treats it as higher priority than its
general training.

---
`

// Creates the brain if missing. Mirrors the CLI's initIfNeeded so the three tools
// stay interchangeable.
export async function initIfNeeded(): Promise<{ created: boolean }> {
  const wasNew = !(await exists(JOURNAL_ROOT))
  await ensureDirs()
  if (!(await exists(CORRECTIONS_FILE))) {
    await writeFile(CORRECTIONS_FILE, SEED, "utf8")
  }
  return { created: wasNew }
}

export async function readCorrections(): Promise<string> {
  if (!(await exists(CORRECTIONS_FILE))) return ""
  return readFile(CORRECTIONS_FILE, "utf8")
}

export function countCorrections(corrections: string): number {
  return corrections.split("\n").filter((l) => l.startsWith("## ")).length
}

// Byte-for-byte the same append shape as the CLI's appendCorrection:
// leading blank line, dated header, blank line, body, blank line, italic reason.
export async function appendCorrection(correction: string, reasoning?: string): Promise<void> {
  await ensureDirs()
  const reasoningBlock = reasoning && reasoning.trim() ? `\n_${reasoning.trim()}_\n` : "\n"
  const entry = `\n## ${today()}\n\n${correction.trim()}\n${reasoningBlock}`
  await appendFile(CORRECTIONS_FILE, entry, "utf8")
}

// Newest entries last (chronological), matching the CLI's readRecentEntries.
export async function readRecentEntries(limit = 10): Promise<Entry[]> {
  if (!(await exists(ENTRIES_DIR))) return []
  const files = await readdir(ENTRIES_DIR)
  const md = files
    .filter((f) => f.endsWith(".md"))
    .sort()
    .reverse()
    .slice(0, limit)
  const out: Entry[] = []
  for (const f of md) {
    out.push({ name: f, content: await readFile(join(ENTRIES_DIR, f), "utf8") })
  }
  return out.reverse()
}

// New capability the CLI never had: write a dated entry. Never overwrites; on a
// filename collision it appends a numeric suffix. No em dashes in the title line.
export async function writeEntry(title: string, body: string): Promise<{ name: string; path: string }> {
  await ensureDirs()
  const date = today()
  const base = slugify(title)
  let name = `${date}-${base}.md`
  let n = 2
  while (await exists(join(ENTRIES_DIR, name))) {
    name = `${date}-${base}-${n}.md`
    n += 1
  }
  const path = join(ENTRIES_DIR, name)
  const content = `# ${date}: ${title.trim()}\n\n${body.trim()}\n`
  await writeFile(path, content, "utf8")
  return { name, path }
}
