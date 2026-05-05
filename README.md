# Command Centre

A local Next.js dashboard that displays all your Claude Code skills as clickable cards. Click a skill, add context, hit Run, and watch the output stream back in real-time. Think of it as a visual launcher for all your automation — outreach, email, planning, YouTube transcripts, and anything else you've built as a skill.

## How it works

```
┌─────────────────────────────────────────────────┐
│  Browser (localhost:3000)                        │
│  ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐       │
│  │/daily │ │/outreach│ │/youtube│ │/reply │ ...  │
│  └───┬───┘ └───────┘ └───────┘ └───────┘       │
│      │ click                                     │
│      ▼                                           │
│  ┌─────────────────────────────────────┐         │
│  │ Context: "Twist Bioscience"         │         │
│  │ [Run]  [Stop]     Running... 4s     │         │
│  │ ┌─────────────────────────────────┐ │         │
│  │ │ Streaming output...█            │ │         │
│  │ └─────────────────────────────────┘ │         │
│  └─────────────────────────────────────┘         │
└─────────────────────────────────────────────────┘
        │
        │ POST /api/run { skill, context }
        ▼
┌─────────────────────────────────────────────────┐
│  Next.js API route                               │
│  spawns: claude -p "/<skill> <context>"          │
│  streams: --output-format stream-json            │
│  returns: Server-Sent Events                     │
└─────────────────────────────────────────────────┘
```

## Features

- **Skill discovery** — reads `~/.claude/skills/*/SKILL.md` frontmatter automatically
- **Streaming output** — real-time SSE from Claude CLI, rendered as markdown
- **Cancel** — red Stop button kills the running process mid-stream
- **Elapsed timer** — shows seconds elapsed so you know it's alive
- **Waiting indicator** — pulsing dots before first output arrives
- **Blinking cursor** — terminal-style cursor while output is streaming
- **Context hints** — skills can declare a `context_hint` in frontmatter to guide input
- **Run history** — last 20 runs saved to localStorage with preview, context restore, and Re-run button
- **URL persistence** — expanded skill synced to URL hash (survives refresh)
- **Keyboard shortcut** — Cmd+Enter to submit
- **Localhost only** — binds to 127.0.0.1, not exposed to network

## Getting started

```bash
npm install
npm run dev
# Open http://localhost:3000  (dev server uses Next.js default port)
```

## Auto-start on login

```bash
chmod +x scripts/install.sh
./scripts/install.sh
```

This creates a launchd plist that builds and starts the dashboard on port **3100** automatically. To remove:

```bash
./scripts/install.sh uninstall
```

To use a different port:

```bash
PORT=4000 ./scripts/install.sh
```

### Checking if the agent is healthy

```bash
curl http://localhost:3100/api/health   # should return {"ok":true}
```

If the agent has died silently, check the logs:

```bash
tail -f ~/Library/Logs/dashboard/stderr.log
tail -f ~/Library/Logs/dashboard/stdout.log
```

## Adding context hints to skills

In any `~/.claude/skills/<name>/SKILL.md`, add a `context_hint` field to the YAML frontmatter:

```yaml
---
name: outreach
description: Draft cold outreach emails...
context_hint: "Company name or URL"
---
```

This becomes the placeholder text in the textarea. Skills without a hint show "No context needed — just hit Run."

## Tech stack

- Next.js 16 (App Router)
- React 19
- Tailwind CSS 4
- `react-markdown` for output rendering
- Claude CLI (`claude -p` with `--output-format stream-json`)

## File structure

```
app/
├── api/
│   ├── health/route.ts   # GET — returns {"ok":true}, used for agent health checks
│   ├── skills/route.ts   # GET — reads ~/.claude/skills/*/SKILL.md
│   └── run/route.ts      # POST — spawns claude, streams SSE
├── layout.tsx
├── page.tsx              # Client UI — cards, streaming, history
└── globals.css
scripts/
└── install.sh            # launchd auto-start installer
```

## Requirements

- Node.js 20+ (nvm recommended)
- Claude Code CLI installed and authenticated
- Skills in `~/.claude/skills/` with SKILL.md files
