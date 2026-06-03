"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

type Mode = "journal" | "therapy"
type Role = "you" | "claude"
type Msg = { id: string; role: Role; text: string; error?: string }
type Threads = Record<Mode, Msg[]>
type Sessions = Record<Mode, string | undefined>
type Brain = { journalRoot: string; correctionsCount: number; entries: { name: string; title: string }[] }
type Ev =
  | { type: "session"; sessionId: string }
  | { type: "delta"; text: string }
  | { type: "error"; message: string }
  | { type: "done" }

const GREETING: Record<Mode, string> = {
  journal: "What's on your mind?",
  therapy: "What's going on?",
}

const LS_THREADS = "claude-journal-web/threads"
const LS_SESSIONS = "claude-journal-web/sessions"
const MAX_PER_MODE = 200

export default function Page() {
  const [mode, setMode] = useState<Mode>("journal")
  const [threads, setThreads] = useState<Threads>({ journal: [], therapy: [] })
  const [input, setInput] = useState("")
  const [busy, setBusy] = useState(false)
  const [streamingId, setStreamingId] = useState<string | null>(null)
  const [streamingMode, setStreamingMode] = useState<Mode | null>(null)
  const [brain, setBrain] = useState<Brain | null>(null)
  const [modal, setModal] = useState<null | "entry" | "correction">(null)
  const [hydrated, setHydrated] = useState(false)
  const [storageWarning, setStorageWarning] = useState("")
  const scrollRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const sessionsRef = useRef<Sessions>({ journal: undefined, therapy: undefined })
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refreshBrain = useCallback(async () => {
    try {
      const r = await fetch("/api/brain", { cache: "no-store" })
      if (r.ok) setBrain(await r.json())
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    refreshBrain()
  }, [refreshBrain])

  // Rehydrate threads + sessions from the browser so nothing is lost on reload.
  useEffect(() => {
    try {
      const t = localStorage.getItem(LS_THREADS)
      if (t) {
        const parsed = JSON.parse(t) as Threads
        if (parsed && Array.isArray(parsed.journal) && Array.isArray(parsed.therapy)) {
          setThreads(parsed)
        }
      }
      const s = localStorage.getItem(LS_SESSIONS)
      if (s) {
        const ps = JSON.parse(s)
        if (ps && typeof ps === "object" && !Array.isArray(ps)) {
          sessionsRef.current = {
            journal: typeof ps.journal === "string" ? ps.journal : undefined,
            therapy: typeof ps.therapy === "string" ? ps.therapy : undefined,
          }
        }
      }
    } catch {
      /* ignore corrupt storage */
    } finally {
      setHydrated(true)
    }
  }, [])

  // Persist threads (debounced) once hydration has committed, so the initial empty
  // state can never clobber a saved conversation. Caps history and surfaces quota
  // failures instead of silently dropping writes.
  useEffect(() => {
    if (!hydrated) return
    if (persistTimer.current) clearTimeout(persistTimer.current)
    persistTimer.current = setTimeout(() => {
      const trimmed: Threads = {
        journal: threads.journal.slice(-MAX_PER_MODE),
        therapy: threads.therapy.slice(-MAX_PER_MODE),
      }
      try {
        localStorage.setItem(LS_THREADS, JSON.stringify(trimmed))
        setStorageWarning("")
      } catch {
        try {
          const small: Threads = { journal: threads.journal.slice(-40), therapy: threads.therapy.slice(-40) }
          localStorage.setItem(LS_THREADS, JSON.stringify(small))
          setStorageWarning("Browser storage is full. Older messages are no longer being saved. Use + entry to keep this conversation.")
        } catch {
          setStorageWarning("Browser storage is full. This conversation is NOT being saved. Use + entry now to keep it.")
        }
      }
    }, 500)
    return () => {
      if (persistTimer.current) clearTimeout(persistTimer.current)
    }
  }, [threads, hydrated])

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [threads, mode])

  const current = threads[mode]

  async function send() {
    const prompt = input.trim()
    if (!prompt || busy) return
    const sendMode = mode // an in-flight reply lands in this mode's thread even if you switch view
    setInput("")
    if (composerRef.current) composerRef.current.style.height = "auto"
    setBusy(true)
    setStreamingMode(sendMode)

    const youId = crypto.randomUUID()
    const aiId = crypto.randomUUID()
    setStreamingId(aiId)
    setThreads((p) => ({
      ...p,
      [sendMode]: [...p[sendMode], { id: youId, role: "you", text: prompt }, { id: aiId, role: "claude", text: "" }],
    }))
    const update = (fn: (m: Msg) => Msg) =>
      setThreads((p) => ({ ...p, [sendMode]: p[sendMode].map((m) => (m.id === aiId ? fn(m) : m)) }))

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, mode: sendMode, resume: sessionsRef.current[sendMode] }),
      })
      if (!res.ok || !res.body) throw new Error(`request failed (${res.status})`)

      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ""
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let nl: number
          while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl).trim()
            buf = buf.slice(nl + 1)
            if (!line) continue
            let ev: Ev
            try {
              ev = JSON.parse(line) as Ev
            } catch {
              continue
            }
            if (ev.type === "session") {
              sessionsRef.current[sendMode] = ev.sessionId
              try {
                localStorage.setItem(LS_SESSIONS, JSON.stringify(sessionsRef.current))
              } catch {
                /* ignore */
              }
            } else if (ev.type === "delta") update((m) => ({ ...m, text: m.text + ev.text }))
            else if (ev.type === "error") update((m) => ({ ...m, error: friendlyError(ev.message) }))
          }
        }
      } finally {
        reader.releaseLock()
      }
    } catch (e) {
      update((m) => ({ ...m, error: e instanceof Error ? e.message : String(e) }))
    } finally {
      setBusy(false)
      setStreamingId(null)
      setStreamingMode(null)
    }
  }

  function clearThread() {
    if (busy) return
    if (current.length && !confirm(`Clear the ${mode} conversation? Saved entries are not affected.`)) return
    setThreads((p) => ({ ...p, [mode]: [] }))
    sessionsRef.current[mode] = undefined
    try {
      localStorage.setItem(LS_SESSIONS, JSON.stringify(sessionsRef.current))
    } catch {
      /* ignore */
    }
  }

  function onKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      send()
    }
  }

  const transcript = current.map((m) => `${m.role}: ${m.text}`).join("\n\n")

  return (
    <div className="app" data-mode={mode}>
      <aside className="sidebar">
        <div className="brand">
          journal<span className="dot">.</span>
        </div>
        <div className="side-section">
          <h3>brain</h3>
          <div className="stat">
            <b>{brain?.correctionsCount ?? "..."}</b> corrections
          </div>
          <div className="stat">
            <b>{brain?.entries.length ?? "..."}</b> recent entries
          </div>
        </div>
        <div className="side-section">
          <h3>recent entries</h3>
          {brain?.entries.length ? (
            brain.entries.map((e) => {
              const date = e.name.slice(0, 10)
              const title = e.title.replace(/^\d{4}-\d{2}-\d{2}:?\s*/, "")
              return (
                <div className="entry-item" key={e.name}>
                  <span className="date">{date}</span> {title}
                </div>
              )
            })
          ) : (
            <div className="stat">none yet</div>
          )}
        </div>
        <div className="side-section" style={{ marginTop: "auto" }}>
          <h3>location</h3>
          <div className="rootpath">{brain?.journalRoot}</div>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div className="modes">
            <button className={`mode-pill ${mode === "journal" ? "active" : ""}`} onClick={() => setMode("journal")}>
              journal
              {streamingMode === "journal" && mode !== "journal" && <span className="pill-dot" title="replying" />}
            </button>
            <button className={`mode-pill ${mode === "therapy" ? "active" : ""}`} onClick={() => setMode("therapy")}>
              therapy
              {streamingMode === "therapy" && mode !== "therapy" && <span className="pill-dot" title="replying" />}
            </button>
          </div>
          <div className="actions">
            <button className="btn ghost" onClick={clearThread} disabled={!current.length || busy} title="clear this conversation">
              clear
            </button>
            <button className="btn" onClick={() => setModal("entry")} disabled={!current.length}>
              + entry
            </button>
            <button className="btn" onClick={() => setModal("correction")}>
              + correction
            </button>
          </div>
        </div>

        <div className="scroll" ref={scrollRef}>
          {current.length === 0 ? (
            <div className="empty">
              <div className="big">{GREETING[mode]}</div>
              <div>
                {mode === "therapy"
                  ? "Active mode. Reframing, grounding, one step at a time."
                  : "Reflective mode. I listen and ask, I do not solve unless you ask."}
              </div>
            </div>
          ) : (
            <div className="thread">
              {current.map((m) => (
                <div className={`turn ${m.role}`} key={m.id}>
                  <div className="who">{m.role}</div>
                  <div className="bubble">
                    {m.role === "claude" ? (
                      <>
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.text}</ReactMarkdown>
                        {m.id === streamingId && <span className="cursor" />}
                      </>
                    ) : (
                      m.text
                    )}
                  </div>
                  {m.error && <div className="errline">{m.error}</div>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="composer-wrap">
          <div className="composer">
            <textarea
              ref={composerRef}
              value={input}
              onChange={(e) => {
                setInput(e.target.value)
                const el = e.currentTarget
                el.style.height = "auto"
                el.style.height = `${el.scrollHeight}px`
              }}
              onKeyDown={onKey}
              rows={1}
              placeholder={`Write to ${mode}...`}
              autoFocus
            />
            <button className="btn primary" onClick={send} disabled={busy || !input.trim()}>
              {busy ? "..." : "send"}
            </button>
          </div>
          {streamingMode && streamingMode !== mode && (
            <div className="hint">The {streamingMode} thread is still replying. Switch back to {streamingMode} to watch it, or wait here.</div>
          )}
          {storageWarning && <div className="errline">{storageWarning}</div>}
          <div className="hint">
            Enter to send, Shift+Enter for a new line. Each mode keeps its own thread, saved in this browser as you go.
          </div>
        </div>
      </main>

      {modal === "entry" && (
        <EntryModal defaultBody={transcript} onClose={() => setModal(null)} onSaved={refreshBrain} />
      )}
      {modal === "correction" && <CorrectionModal onClose={() => setModal(null)} onSaved={refreshBrain} />}
    </div>
  )
}

function friendlyError(raw: string): string {
  if (/billing|credit/i.test(raw)) return "Auth fell back to the API key (no credits). Restart with ANTHROPIC_API_KEY unset."
  if (/authentication/i.test(raw)) return "Not authenticated. Make sure you are logged into Claude Code."
  return `error: ${raw}`
}

// Accessible modal shell: dialog roles, Escape to close, focus trap, focus restore.
function Modal({ titleId, onClose, children }: { titleId: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key !== "Tab") return
      const root = ref.current
      if (!root) return
      const focusable = root.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'
      )
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      opener?.focus?.()
    }
  }, [onClose])

  return (
    <div className="overlay" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={ref}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  )
}

function EntryModal({
  defaultBody,
  onClose,
  onSaved,
}: {
  defaultBody: string
  onClose: () => void
  onSaved: () => void
}) {
  const [title, setTitle] = useState("")
  const [body, setBody] = useState(defaultBody)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState("")

  async function save() {
    if (!title.trim() || !body.trim()) {
      setErr("title and body are required")
      return
    }
    setSaving(true)
    setErr("")
    try {
      const r = await fetch("/api/entry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, body }),
      })
      if (!r.ok) throw new Error(await r.text())
      onSaved()
      onClose()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      setSaving(false)
    }
  }

  return (
    <Modal titleId="entry-modal-title" onClose={onClose}>
      <h2 id="entry-modal-title">Save an entry</h2>
      <div className="field">
        <label htmlFor="entry-title">Title</label>
        <input id="entry-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="a short title" autoFocus />
      </div>
      <div className="field">
        <label htmlFor="entry-body">Entry</label>
        <textarea id="entry-body" value={body} onChange={(e) => setBody(e.target.value)} rows={8} />
      </div>
      {err && <div className="errline">{err}</div>}
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>
          cancel
        </button>
        <button className="btn primary" onClick={save} disabled={saving}>
          {saving ? "saving..." : "save entry"}
        </button>
      </div>
    </Modal>
  )
}

function CorrectionModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [correction, setCorrection] = useState("")
  const [reasoning, setReasoning] = useState("")
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState("")

  async function save() {
    if (!correction.trim()) {
      setErr("correction text is required")
      return
    }
    setSaving(true)
    setErr("")
    try {
      const r = await fetch("/api/correction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ correction, reasoning }),
      })
      if (!r.ok) throw new Error(await r.text())
      onSaved()
      onClose()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      setSaving(false)
    }
  }

  return (
    <Modal titleId="correction-modal-title" onClose={onClose}>
      <h2 id="correction-modal-title">Save a correction</h2>
      <div className="field">
        <label htmlFor="correction-text">Correction (instruction to future sessions)</label>
        <textarea
          id="correction-text"
          value={correction}
          onChange={(e) => setCorrection(e.target.value)}
          rows={4}
          placeholder="When I surface somatic anxiety after a work trigger, go body-down before strategy."
          autoFocus
        />
      </div>
      <div className="field">
        <label htmlFor="correction-reason">Reason (optional)</label>
        <input id="correction-reason" value={reasoning} onChange={(e) => setReasoning(e.target.value)} placeholder="what prompted it" />
      </div>
      {err && <div className="errline">{err}</div>}
      <div className="modal-actions">
        <button className="btn" onClick={onClose}>
          cancel
        </button>
        <button className="btn primary" onClick={save} disabled={saving}>
          {saving ? "saving..." : "save correction"}
        </button>
      </div>
    </Modal>
  )
}
