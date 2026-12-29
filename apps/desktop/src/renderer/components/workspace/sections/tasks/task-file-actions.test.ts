import { beforeEach, describe, expect, it, vi } from "vitest";

const trpcInvoke = vi.fn();
vi.mock("../../../../lib/trpc-client", () => ({ trpcInvoke }));

const { archiveCompletedTasks, createTodoFile } = await import("./task-file-actions");

const content = "## Done\n- [x] shipped it\n\n## Todo\n- [ ] open\n";
const writeFile = { mutateAsync: vi.fn(async () => undefined) };
const args = { content, filePath: "/p/docs/TODO.md", projectPath: "/p", writeFile };

function route(handlers: Record<string, () => unknown>) {
  trpcInvoke.mockImplementation(async (path: string) => {
    const h = handlers[path];
    if (!h) throw new Error(`unexpected ${path}`);
    return h();
  });
}

beforeEach(() => {
  trpcInvoke.mockReset();
  writeFile.mutateAsync.mockClear();
});

describe("archiveCompletedTasks", () => {
  it("creates the archive when it does not exist", async () => {
    route({ "files.exists": () => ({ exists: false }) });
    const next = await archiveCompletedTasks(args);
    expect(next).not.toContain("shipped it");
    const [{ path, content: written }] = writeFile.mutateAsync.mock.calls[0] as unknown as [
      { path: string; content: string },
    ];
    expect(path).toBe("/p/docs/tasks_completed.md");
    expect(written).toMatch(/^# Completed Tasks\n/);
    expect(written).toContain("- [x] shipped it");
  });

  it("appends to an existing archive", async () => {
    route({
      "files.exists": () => ({ exists: true }),
      "files.readFile": () => ({ content: "# Completed Tasks\n- [x] old\n" }),
    });
    await archiveCompletedTasks(args);
    const [{ content: written }] = writeFile.mutateAsync.mock.calls[0] as unknown as [
      { content: string },
    ];
    expect(written.startsWith("# Completed Tasks\n- [x] old\n")).toBe(true);
    expect(written).toContain("- [x] shipped it");
  });

  it("aborts without writing when the existing archive cannot be read", async () => {
    route({
      "files.exists": () => ({ exists: true }),
      "files.readFile": () => {
        throw new Error("Permission denied");
      },
    });
    await expect(archiveCompletedTasks(args)).rejects.toThrow("Permission denied");
    expect(writeFile.mutateAsync).not.toHaveBeenCalled();
  });

  it("does nothing when no task is completed", async () => {
    expect(await archiveCompletedTasks({ ...args, content: "## Todo\n- [ ] a\n" })).toBeNull();
    expect(trpcInvoke).not.toHaveBeenCalled();
  });
});

describe("createTodoFile", () => {
  it("leaves an existing docs/.gitkeep alone", async () => {
    route({ "files.exists": () => ({ exists: true }) });
    await createTodoFile({ projectName: "P", projectPath: "/p", writeFile });
    expect(trpcInvoke).not.toHaveBeenCalledWith("files.writeFile", expect.anything());
    expect(writeFile.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it("creates docs/.gitkeep when missing", async () => {
    route({ "files.exists": () => ({ exists: false }), "files.writeFile": () => undefined });
    await createTodoFile({ projectName: "P", projectPath: "/p", writeFile });
    expect(trpcInvoke).toHaveBeenCalledWith("files.writeFile", {
      path: "/p/docs/.gitkeep",
      content: "",
    });
  });
});
