import { parseTaskBoard, splitLines } from "../../../../lib/markdown-tasks";
import { trpcInvoke } from "../../../../lib/trpc-client";

interface WriteFileMutation {
  mutateAsync: (args: { path: string; content: string }) => Promise<unknown>;
}

interface ArchiveArgs {
  content: string;
  filePath: string;
  projectPath: string;
  writeFile: WriteFileMutation;
}

/** Archive all completed tasks to docs/tasks_completed.md, return the new TODO content. */
export async function archiveCompletedTasks({
  content,
  filePath,
  projectPath,
  writeFile,
}: ArchiveArgs): Promise<string | null> {
  const parsedBoard = parseTaskBoard(content, filePath);
  const allTasks = Object.values(parsedBoard.columns).flat();
  const completed = allTasks.filter((t) => t.completed);
  if (completed.length === 0) return null;

  const date = new Date().toISOString().split("T")[0];
  const archiveLines = completed.map((t) => `- [x] ${t.text}`).join("\n");
  const archiveEntry = `\n## Archived ${date}\n${archiveLines}\n`;

  const archivePath = `${projectPath}/docs/tasks_completed.md`;
  // Appending rewrites the whole file: one that did not come back whole must never be written
  const { exists } = await trpcInvoke<{ exists: boolean }>("files.exists", { path: archivePath });
  let archiveContent = `# Completed Tasks\n${archiveEntry}`;
  if (exists) {
    const previous = await trpcInvoke<{ kind: string; content: string; notUtf8?: boolean }>(
      "files.readFile",
      { path: archivePath },
    );
    // Over 5 MB or binary comes back with empty content and no error
    if (previous.kind !== "text" || previous.notUtf8)
      throw new Error("docs/tasks_completed.md is too large or not UTF-8 text");
    archiveContent = `${previous.content}${archiveEntry}`;
  }
  await writeFile.mutateAsync({ path: archivePath, content: archiveContent });

  const sortedLines = completed.map((t) => t.line).sort((a, b) => b - a);
  const { lines, eol } = splitLines(content);
  for (const line of sortedLines) {
    lines.splice(line, 1);
  }
  return lines.join(eol);
}

interface CreateTodoArgs {
  projectName: string;
  projectPath: string;
  writeFile: WriteFileMutation;
}

/** The path of the project's docs/TODO.md, written from a template when there is none. */
export async function createTodoFile({
  projectName,
  projectPath,
  writeFile,
}: CreateTodoArgs): Promise<string> {
  const todoPath = `${projectPath}/docs/TODO.md`;
  const template = `# ${projectName} — Task Board

## Backlog
- [ ] Define project requirements
- [ ] Setup development environment

## Todo

## In Progress

## Validated

## Done

---
> Managed by Exegol. Move tasks between sections to update status.
> Tags: #feature #bug #refactor #docs | Priority: !high !medium !low | Agent: @claude-code
`;
  const isThere = async (path: string) =>
    (await trpcInvoke<{ exists: boolean }>("files.exists", { path })).exists;
  if (await isThere(todoPath)) return todoPath;
  // Writing docs/.gitkeep creates the directory
  const gitkeep = `${projectPath}/docs/.gitkeep`;
  if (!(await isThere(gitkeep)))
    await trpcInvoke("files.writeFile", { path: gitkeep, content: "" });
  await writeFile.mutateAsync({ path: todoPath, content: template });
  return todoPath;
}
