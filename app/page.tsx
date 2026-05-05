"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import ReactMarkdown from "react-markdown";

interface Skill {
  name: string;
  description: string;
  folder: string;
  context_hint?: string;
}

interface RunRecord {
  skillName: string;
  folder: string;
  context: string;
  timestamp: number;
  preview: string;
}

const HISTORY_KEY = "dashboard:run-history";
const MAX_HISTORY = 20;

function loadHistory(): RunRecord[] {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveHistory(record: RunRecord) {
  const history = loadHistory();
  const next = [record, ...history].slice(0, MAX_HISTORY);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
}

function formatTime(ts: number) {
  const d = new Date(ts);
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function Home() {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [skillsError, setSkillsError] = useState<string | null>(null);
  const [skillsLoaded, setSkillsLoaded] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [context, setContext] = useState("");
  const [running, setRunning] = useState<string | null>(null);
  const [output, setOutput] = useState("");
  const [history, setHistory] = useState<RunRecord[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const [streamStatus, setStreamStatus] = useState<"idle" | "connecting" | "receiving" | "waiting">("idle");
  const [idleSince, setIdleSince] = useState(0);
  const outputRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const currentSkillRef = useRef<Skill | null>(null);
  const outputAccRef = useRef("");
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastChunkRef = useRef<number>(0);
  const idleTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchSkills = useCallback(() => {
    setSkillsError(null);
    setSkillsLoaded(false);
    fetch("/api/skills")
      .then((r) => {
        if (!r.ok) throw new Error(`Server returned ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (!Array.isArray(data) || data.length === 0) {
          throw new Error("No skills found in ~/.claude/skills/");
        }
        setSkills(data);
        setSkillsLoaded(true);
      })
      .catch((err) => {
        setSkillsError(err.message || "Failed to load skills");
        setSkillsLoaded(true);
      });
  }, []);

  // Load skills on mount
  useEffect(() => {
    fetchSkills();
  }, [fetchSkills]);

  // Load history from localStorage on mount
  useEffect(() => {
    setHistory(loadHistory());
  }, []);

  // Sync expanded state with URL hash
  useEffect(() => {
    const onHashChange = () => {
      const hash = window.location.hash.slice(1);
      setExpanded(hash || null);
      setOutput("");
      setContext("");
    };
    window.addEventListener("hashchange", onHashChange);
    // Initialise from URL on first load
    const initial = window.location.hash.slice(1);
    if (initial) setExpanded(initial);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // Auto-scroll output
  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [output]);

  // Update currentSkillRef when expanded changes
  useEffect(() => {
    if (expanded) {
      currentSkillRef.current = skills.find((s) => s.folder === expanded) ?? null;
    } else {
      currentSkillRef.current = null;
    }
  }, [expanded, skills]);

  // Fix #8: optionally restore context when navigating from history
  function expandSkill(folder: string, restoredContext?: string) {
    window.location.hash = folder;
    setExpanded(folder);
    setOutput("");
    setContext(restoredContext ?? "");
    outputAccRef.current = "";
  }

  function collapseSkill() {
    history; // keep reference fresh
    window.location.hash = "";
    setExpanded(null);
    setOutput("");
    outputAccRef.current = "";
  }

  // Fix #8: accept optional contextOverride so Re-run can bypass stale state
  async function runSkillWithContext(skill: Skill, contextOverride?: string) {
    if (running) return;
    const activeContext = contextOverride !== undefined ? contextOverride : context;
    setRunning(skill.folder);
    setOutput("");
    setElapsed(0);
    setStreamStatus("connecting");
    setIdleSince(0);
    outputAccRef.current = "";
    lastChunkRef.current = Date.now();

    // Start elapsed timer
    const start = Date.now();
    timerRef.current = setInterval(() => {
      setElapsed(Math.floor((Date.now() - start) / 1000));
    }, 1000);

    // Start idle-detection ticker: marks stream as "waiting" if no chunk for 5s
    idleTimerRef.current = setInterval(() => {
      const gap = Math.floor((Date.now() - lastChunkRef.current) / 1000);
      if (gap >= 5) {
        setStreamStatus("waiting");
        setIdleSince(gap);
      }
    }, 500);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ skill: skill.folder, context: activeContext }),
        signal: ctrl.signal,
      });

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      if (!reader) return;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value);
        const lines = chunk.split("\n");
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const data = JSON.parse(line.slice(6));
            if (data.text) {
              lastChunkRef.current = Date.now();
              setStreamStatus("receiving");
              outputAccRef.current += data.text;
              setOutput(outputAccRef.current);
            } else if (data.error) {
              lastChunkRef.current = Date.now();
              setStreamStatus("receiving");
              outputAccRef.current += `\n\x00ERROR\x00${data.error}\x00`;
              setOutput(outputAccRef.current);
            } else if (data.done) {
              setRunning(null);
            }
          } catch {
            // Skip malformed lines
          }
        }
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") {
        // User cancelled — no message needed
      } else {
        // Network-level failure
        outputAccRef.current += `\n\x00CONNLOST\x00`;
        setOutput(outputAccRef.current);
      }
    } finally {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
      if (idleTimerRef.current) clearInterval(idleTimerRef.current);
      idleTimerRef.current = null;
      setStreamStatus("idle");
      setRunning(null);
      abortRef.current = null;

      // Save to history — strip sentinel markers for the preview
      const preview = outputAccRef.current
        .replace(/\x00ERROR\x00(.*?)\x00/g, "[Error: $1]")
        .replace(/\x00CONNLOST\x00/g, "[Connection lost]")
        .slice(0, 500);
      if (preview) {
        const record: RunRecord = {
          skillName: skill.name,
          folder: skill.folder,
          // Fix #8: store full context so it can be restored
          context: outputAccRef.current ? activeContext : "",
          timestamp: Date.now(),
          preview,
        };
        saveHistory(record);
        setHistory(loadHistory());
      }
    }
  }

  // Convenience wrapper for normal (non-Re-run) invocations
  function runSkill(skill: Skill) {
    return runSkillWithContext(skill);
  }

  function cancelRun() {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    if (idleTimerRef.current) clearInterval(idleTimerRef.current);
    idleTimerRef.current = null;
    setStreamStatus("idle");
    setRunning(null);
  }

  // Keyboard shortcut: Cmd+Enter in textarea
  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>, skill: Skill) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      if (!running) runSkill(skill);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-8">
      <header className="max-w-5xl mx-auto mb-10">
        <h1 className="text-3xl font-semibold tracking-tight">Command centre</h1>
        <p className="text-zinc-400 mt-2">Your Claude Code skills, ready to run.</p>
      </header>

      <main className="max-w-5xl mx-auto">
        {/* Error state */}
        {skillsLoaded && skillsError && (
          <div className="flex flex-col items-center gap-4 py-20 text-center">
            <p className="text-red-400 text-sm">{skillsError}</p>
            <button
              onClick={fetchSkills}
              className="px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm"
            >
              Retry
            </button>
          </div>
        )}

        {/* Loading state */}
        {!skillsLoaded && !skillsError && (
          <p className="text-center text-zinc-500 mt-20">Loading skills...</p>
        )}

        {/* Skills grid */}
        {skillsLoaded && !skillsError && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {skills.map((skill) => {
              const isExpanded = expanded === skill.folder;
              const isRunning = running === skill.folder;
              const hasContextHint = Boolean(skill.context_hint);
              const placeholder = skill.context_hint ?? "Add context (optional)...";

              return (
                <div
                  key={skill.folder}
                  className={`rounded-xl border transition-all duration-200 ${
                    isExpanded
                      ? "col-span-full border-indigo-500/50 bg-zinc-900"
                      : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-600 hover:bg-zinc-900 cursor-pointer"
                  }`}
                  onClick={() => {
                    if (!isExpanded && !running) {
                      expandSkill(skill.folder);
                    }
                  }}
                >
                  <div className="p-5">
                    <div className="flex items-start justify-between">
                      <div>
                        <h2 className="text-lg font-medium text-zinc-50">
                          /{skill.name}
                        </h2>
                        <p className="text-sm text-zinc-400 mt-1 line-clamp-2">
                          {skill.description}
                        </p>
                      </div>
                      {isExpanded && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isRunning) collapseSkill();
                          }}
                          className="text-zinc-500 hover:text-zinc-300 text-xl leading-none ml-4 shrink-0"
                        >
                          &times;
                        </button>
                      )}
                    </div>

                    {isExpanded && (
                      <div className="mt-4 space-y-4">
                        {hasContextHint ? (
                          <textarea
                            ref={textareaRef}
                            value={context}
                            onChange={(e) => setContext(e.target.value)}
                            onKeyDown={(e) => handleKeyDown(e, skill)}
                            placeholder={placeholder}
                            className="w-full h-24 bg-zinc-800 border border-zinc-700 rounded-lg p-3 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500 resize-none"
                            disabled={isRunning}
                          />
                        ) : (
                          <p className="text-xs text-zinc-500 italic">
                            No context needed — just hit Run.
                          </p>
                        )}

                        <div className="flex items-center gap-3">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              runSkill(skill);
                            }}
                            disabled={isRunning}
                            className={`px-5 py-2.5 rounded-lg font-medium text-sm transition-colors ${
                              isRunning
                                ? "bg-zinc-700 text-zinc-400 cursor-not-allowed"
                                : "bg-indigo-600 hover:bg-indigo-500 text-white"
                            }`}
                          >
                            {isRunning ? `Running... ${elapsed}s` : "Run"}
                          </button>

                          {isRunning && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                cancelRun();
                              }}
                              className="px-5 py-2.5 rounded-lg font-medium text-sm transition-colors bg-red-700 hover:bg-red-600 text-white"
                            >
                              Stop
                            </button>
                          )}
                        </div>

                        {/* Stream status line */}
                        {isRunning && (
                          <div className="flex items-center gap-2 h-5">
                            {streamStatus === "connecting" && (
                              <span className="text-xs text-zinc-500">Connecting...</span>
                            )}
                            {streamStatus === "receiving" && (
                              <>
                                <span className="w-2 h-2 rounded-full bg-green-500 shrink-0" />
                                <span className="text-xs text-zinc-400">Receiving output...</span>
                              </>
                            )}
                            {streamStatus === "waiting" && (
                              <>
                                <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                                <span className="text-xs text-zinc-400">Idle for {idleSince}s — Claude is thinking</span>
                              </>
                            )}
                          </div>
                        )}

                        {isRunning && !output && (
                          <div className="mt-4 p-4 bg-zinc-950 border border-zinc-800 rounded-lg flex items-center gap-3">
                            <div className="flex gap-1">
                              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse" />
                              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse [animation-delay:150ms]" />
                              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse [animation-delay:300ms]" />
                            </div>
                            <span className="text-sm text-zinc-500">Waiting for response...</span>
                          </div>
                        )}

                        {output && (
                          <div
                            ref={outputRef}
                            className="mt-4 bg-zinc-950 border border-zinc-800 rounded-lg text-sm text-zinc-300 overflow-auto max-h-96"
                          >
                            {/* Fix #10: convert sentinel markers to markdown-native blockquotes,
                                then render the whole output as a single ReactMarkdown pass */}
                            <div className="p-4 prose prose-invert prose-sm max-w-none">
                              <ReactMarkdown>
                                {output
                                  .replace(/\x00ERROR\x00(.*?)\x00/g, (_m, msg) => `\n\n> ⚠️ Error: ${msg}\n\n`)
                                  .replace(/\x00CONNLOST\x00/g, "\n\n> ⚠️ Connection lost — could not reach Claude. Check that the terminal process is still running and try again.\n\n")}
                              </ReactMarkdown>
                              {isRunning && (
                                <span className="inline-block w-2 h-4 bg-indigo-400 animate-pulse ml-0.5 align-text-bottom" />
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Recent runs */}
        {history.length > 0 && (
          <section className="mt-12">
            <h2 className="text-sm font-medium text-zinc-400 uppercase tracking-widest mb-4">
              Recent runs
            </h2>
            <div className="space-y-2">
              {history.map((record, i) => (
                <div
                  key={i}
                  className="flex items-start gap-4 rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 cursor-pointer hover:border-zinc-600 hover:bg-zinc-900 transition-colors"
                  onClick={() => expandSkill(record.folder, record.context)}
                >
                  <div className="shrink-0 text-indigo-400 font-medium text-sm w-32 truncate">
                    /{record.skillName}
                  </div>
                  <div className="flex-1 min-w-0">
                    {record.context && (
                      <p className="text-xs text-zinc-500 truncate mb-1">
                        {record.context}
                      </p>
                    )}
                    {record.preview.startsWith("[Error:") || record.preview.startsWith("[Connection lost]") ? (
                      <p className="text-xs text-red-400 line-clamp-2 font-mono flex items-start gap-1.5">
                        <span className="shrink-0 mt-px">⚠</span>
                        <span>{record.preview}</span>
                      </p>
                    ) : (
                      <p className="text-xs text-zinc-400 line-clamp-2 font-mono">
                        {record.preview}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs text-zinc-600">{formatTime(record.timestamp)}</span>
                    {/* Fix #8: Re-run button — restores context and immediately runs */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (running) return;
                        const skill = skills.find((s) => s.folder === record.folder);
                        if (!skill) return;
                        // Expand, restore context, then run with the stored context directly
                        expandSkill(record.folder, record.context);
                        setContext(record.context);
                        runSkillWithContext(skill, record.context);
                      }}
                      disabled={!!running}
                      className="text-xs px-2 py-1 rounded bg-zinc-700 hover:bg-zinc-600 text-zinc-300 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Re-run
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
