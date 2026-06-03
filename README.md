# claude-journal-web

A local web UI for your `claude-journal` brain. Two modes, `journal` (reflective) and `therapy` (active: reframing, grounding, one step), with streaming responses, your own self-learning corrections, and dated entry capture.

It runs on your **Claude Code subscription**, not a pay-as-you-go API key, so there is no per-token billing and no "credit balance" failure.

## Local only, by design

This is not a deployable web app and should not be put on Vercel or any host. It needs to run on your machine because it:

- uses your local Claude Code subscription auth (in the macOS keychain),
- spawns the Claude Agent SDK as a subprocess,
- reads and writes your brain on the local filesystem at `~/.journal`.

The server binds to `127.0.0.1` only, so nothing on your network can reach it.

## Run it

```sh
npm install
npm run dev
```

Then open http://localhost:3000. For a faster, non-reloading version: `npm run build && npm run start`.

## The brain

Shared with the [`claude-journal`](https://github.com/0xdeadd/claude-journal) CLI and the journal/therapy skills. Same files, same memory, fully interchangeable:

```
~/.journal/
  corrections.md            # self-learning rules: how to respond to YOU
  entries/YYYY-MM-DD-*.md   # dated entries
```

Override the location with `CLAUDE_JOURNAL_DIR`. Override the model with `CLAUDE_JOURNAL_MODEL` (default `claude-opus-4-8`).

- **+ entry** captures the session as a dated entry (it never overwrites; it suffixes on a name clash).
- **+ correction** appends a durable instruction the model reads at the top of every future session.
- Nothing is written unless you click save. The model itself has no filesystem tools.

## Privacy

Your entries and corrections stay on your machine. The server is localhost-only, the model is given no tools that could exfiltrate the brain, and this repository contains no journal data.

## Safety

`therapy` mode is peer-style support from a tool, not professional care, and it does not diagnose. For genuine risk it points you to real help (in the US or Canada, call or text 988; elsewhere, findahelpline.com). If you are struggling, talk to a real person.
