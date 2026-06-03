import { homedir } from "node:os"
import { join } from "node:path"

const HOME = homedir()

// Same brain as the claude-journal CLI and the journal/therapy skills.
// Override with CLAUDE_JOURNAL_DIR to point at a different brain.
export const JOURNAL_ROOT = process.env.CLAUDE_JOURNAL_DIR ?? join(HOME, ".journal")
export const ENTRIES_DIR = join(JOURNAL_ROOT, "entries")
export const CORRECTIONS_FILE = join(JOURNAL_ROOT, "corrections.md")
