# Implementation plan

Current state: working MVP with streaming execution, cancel, history, and markdown rendering. This plan covers the next round of improvements.

## Priority 1 — Reliability

### 1.1 Handle missing Claude CLI gracefully
- In `api/run/route.ts`, catch ENOENT from spawn
- Return a structured error: "Claude Code CLI not found. Install it with `npm install -g @anthropic-ai/claude-code`."
- Display in UI as a dismissible banner, not inline error

### 1.2 Timeout long-running skills
- Add a configurable timeout (default 5 minutes)
- Show a warning at 60s: "This is taking longer than usual"
- Auto-kill at timeout with clear message

### 1.3 Handle partial stream disconnects
- If the SSE connection drops mid-stream (e.g. laptop sleep), detect it client-side
- Show "Connection lost — output may be incomplete" instead of silent freeze

## Priority 2 — Usability

### 2.1 Skill categories / grouping
- Parse a `category` field from SKILL.md frontmatter (e.g. "Email", "Research", "Ops")
- Group cards by category with section headers
- Skills without a category go into "Other"

### 2.2 Favourite / pin skills
- Click a star to pin a skill to the top of the grid
- Stored in localStorage
- Pinned skills show first regardless of category

### 2.3 Copy output to clipboard
- Add a small copy icon in the top-right of the output panel
- One-click copies the full markdown output
- Brief "Copied" toast confirmation

### 2.4 Full-screen output mode
- When output is long, offer a "maximise" button
- Expands to fill viewport with scroll, dimming cards behind
- Esc or click outside to dismiss

### 2.5 Dark/light mode
- Currently hardcoded dark. Add a toggle in the header.
- Persist preference in localStorage

## Priority 3 — Power features

### 3.1 Skill chaining
- Allow user to define sequences: "run /daily then /outreach with its output"
- Simple JSON config in localStorage or a local file
- Sequential execution with output piped as context

### 3.2 Scheduled runs
- Integrate with the launchd plist or use cron
- UI to schedule a skill to run at a specific time
- Results stored and shown on next dashboard visit

### 3.3 Webhook / notification on completion
- For long-running skills, optionally send a macOS notification via osascript
- Or a simple desktop notification via the Notifications API

### 3.4 Multi-skill parallel execution
- Allow running 2-3 skills simultaneously
- Each gets its own output panel
- Useful for independent research tasks

## Architecture notes for the next developer

- **No database.** All persistence is localStorage + filesystem. Keep it that way unless there's a compelling reason.
- **No auth.** Localhost-only by design. If this ever needs to be exposed, add basic auth or a bearer token at minimum.
- **CLI dependency.** The app is useless without `claude` on PATH. The install script should verify this.
- **Streaming model.** The SSE approach works well. Don't switch to WebSockets unless you need bidirectional communication (e.g. interactive skills).
- **Keep it a single page.** Resist adding routing. The dashboard is one view with expand/collapse states.
- **Tailwind only.** No component library. The styling is simple enough to stay in utility classes.

## How to work on this

```bash
cd /Users/joeybream/projects/manage/dashboard
npm install
npm run dev
# Make changes — hot reload is instant
npx next build  # verify before committing
```

Read AGENTS.md before touching Next.js code — this version has breaking changes from training data.
