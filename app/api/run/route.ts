import { spawn } from "child_process";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const { skill, context } = await request.json();

  if (!skill || typeof skill !== "string") {
    return Response.json({ error: "Missing skill name" }, { status: 400 });
  }

  const prompt = context ? `/${skill} ${context}` : `/${skill}`;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const env: any = { ...process.env, PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH}` };
      delete env.CLAUDECODE;

      const proc = spawn("claude", ["-p", prompt, "--output-format", "stream-json"], { env });

      // Kill the child process when the client disconnects / aborts
      request.signal.addEventListener("abort", () => {
        proc.kill("SIGTERM");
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
                if (block.type === "text" && block.text) {
                  controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text: block.text })}\n\n`));
                }
              }
            }
          } catch {
            // Non-JSON line, skip
          }
        }
      });

      proc.stderr.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        if (text.trim()) {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: text })}\n\n`));
          } catch { /* stream closed */ }
        }
      });

      proc.on("close", (code) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true, exitCode: code })}\n\n`));
          controller.close();
        } catch { /* stream already closed */ }
      });

      proc.on("error", (err) => {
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
