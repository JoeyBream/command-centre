import { spawn } from "child_process";
import { homedir } from "os";

export const dynamic = "force-dynamic";

// Configurable timeout: default 5 minutes
const TIMEOUT_MS = Number(process.env.DASHBOARD_TIMEOUT_MS) || 300_000;

// Fix #3: only surface stderr lines that look like genuine errors
function isRealError(line: string): boolean {
  return /error|failed/i.test(line) || line.trimStart().startsWith("✗");
}

// Fix #7: sanitise context — collapse newlines, trim, block leading "--"
function sanitiseContext(raw: string): string {
  const cleaned = raw.replace(/\n+/g, " ").trim();
  if (cleaned.startsWith("--")) return cleaned.replace(/^-+/, "").trim();
  return cleaned;
}

export async function POST(request: Request) {
  const { skill, context } = await request.json();

  if (!skill || typeof skill !== "string") {
    return Response.json({ error: "Missing skill name" }, { status: 400 });
  }

  // Fix #7: sanitise context before building the prompt
  const safeContext = context ? sanitiseContext(String(context)) : "";
  const prompt = safeContext ? `/${skill} ${safeContext}` : `/${skill}`;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const env: any = { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}` };
      delete env.CLAUDECODE;

      // Fix #2: set cwd to home directory so Claude has proper context
      // Fix #5: detached: true so we can kill the whole process group
      const proc = spawn("claude", ["-p", prompt, "--output-format", "stream-json"], {
        env,
        cwd: homedir(),
        detached: true,
      });

      // Fix #4: auto-kill after TIMEOUT_MS
      const timeoutHandle = setTimeout(() => {
        try {
          // Fix #5: kill entire process group
          if (proc.pid) process.kill(-proc.pid, "SIGTERM");
        } catch { /* process may have already exited */ }
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: "Timed out after 5 minutes" })}\n\n`));
          controller.close();
        } catch { /* stream closed */ }
      }, TIMEOUT_MS);

      // Fix #5: kill the whole process group when the client disconnects / aborts
      request.signal.addEventListener("abort", () => {
        clearTimeout(timeoutHandle);
        try {
          if (proc.pid) process.kill(-proc.pid, "SIGTERM");
        } catch { /* process may have already exited */ }
        try { controller.close(); } catch { /* already closed */ }
      });

      let buffer = "";

      proc.stdout.on("data", (chunk: Buffer) => {
        buffer += chunk.toString();
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const event = JSON.parse(line);
            if (event.type === "assistant" && event.message?.content) {
              for (const block of event.message.content) {
                // Fix #6: handle text blocks
                if (block.type === "text" && block.text) {
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text: block.text })}\n\n`));
                }
                // Fix #6: handle tool_result blocks — extract text content
                if (block.type === "tool_result") {
                  const content = Array.isArray(block.content) ? block.content : [];
                  for (const item of content) {
                    if (item.type === "text" && item.text) {
                      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text: `[tool output] ${item.text}` })}\n\n`));
                    }
                  }
                }
              }
            }
          } catch {
            // Non-JSON line, skip
          }
        }
      });

      // Fix #3: filter stderr — only surface genuine error lines
      proc.stderr.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        for (const line of text.split("\n")) {
          if (!line.trim()) continue;
          if (!isRealError(line)) continue;
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: line })}\n\n`));
          } catch { /* stream closed */ }
        }
      });

      proc.on("close", (code) => {
        clearTimeout(timeoutHandle);
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true, exitCode: code })}\n\n`));
          controller.close();
        } catch { /* stream already closed */ }
      });

      proc.on("error", (err) => {
        clearTimeout(timeoutHandle);
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: err.message })}\n\n`));
          controller.close();
        } catch { /* stream already closed */ }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
