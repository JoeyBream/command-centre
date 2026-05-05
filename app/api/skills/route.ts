import { readdir, readFile } from "fs/promises";
import { join } from "path";
import { homedir } from "os";

export const dynamic = "force-dynamic";

interface Skill {
  name: string;
  description: string;
  folder: string;
  context_hint?: string;
}

function parseFrontmatter(content: string): { name?: string; description?: string; context_hint?: string } {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return {};
  const yaml = match[1];
  const name = yaml.match(/^name:\s*(.+)$/m)?.[1]?.trim();
  const description = yaml.match(/^description:\s*(.+)$/m)?.[1]?.trim();
  const context_hint = yaml.match(/^context_hint:\s*(.+)$/m)?.[1]?.trim();
  return { name, description, context_hint };
}

export async function GET() {
  const skillsDir = join(homedir(), ".claude", "skills");

  try {
    const folders = await readdir(skillsDir, { withFileTypes: true });
    const skills: Skill[] = [];

    for (const folder of folders) {
      if (!folder.isDirectory()) continue;
      const skillFile = join(skillsDir, folder.name, "SKILL.md");
      try {
        const content = await readFile(skillFile, "utf-8");
        const { name, description, context_hint } = parseFrontmatter(content);
        skills.push({
          name: name || folder.name,
          description: description || "",
          folder: folder.name,
          ...(context_hint ? { context_hint } : {}),
        });
      } catch {
        // Skip folders without SKILL.md
      }
    }

    skills.sort((a, b) => a.name.localeCompare(b.name));
    return Response.json(skills);
  } catch {
    return Response.json({ error: "Failed to read skills directory" }, { status: 500 });
  }
}
