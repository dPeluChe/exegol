import { beforeEach, describe, expect, it, vi } from "vitest";

const exec = vi.hoisted(() => vi.fn());
vi.mock("../../lib/exec-file", () => ({ execFileAsync: exec }));
vi.mock("../../db/client", () => ({ getDb: () => ({}) }));
vi.mock("../../security/keystore", () => ({ getApiKey: () => "saved-token" }));

import { ghCallsLastHour, ghPace, resetGhGateway, runGh } from "./gh-gateway";

describe("runGh", () => {
  beforeEach(() => {
    exec.mockReset();
    resetGhGateway();
  });

  it("counts every call and hands the saved token to gh alone", async () => {
    exec.mockResolvedValue({ stdout: "ok" });
    expect(await runGh(["issue", "list"])).toBe("ok");
    expect(ghCallsLastHour()).toBe(1);
    expect(exec.mock.calls[0]?.[2].env.GH_TOKEN).toBe("saved-token");
    expect(process.env.GH_TOKEN).not.toBe("saved-token");
  });

  it("pauses polls once GitHub refuses for its rate limit, and the person's actions still run", async () => {
    exec.mockRejectedValueOnce(
      Object.assign(new Error("x"), { stderr: "API rate limit exceeded" }),
    );
    await expect(runGh(["pr", "view"])).rejects.toThrow();
    expect(ghPace()).toBe("paused");
    exec.mockResolvedValue({ stdout: "" });
    await expect(runGh(["pr", "merge"])).resolves.toBe("");
  });

  it("a reading that lands after a refusal does not lift the pause", async () => {
    const reset = Math.ceil(Date.now() / 1000) + 600;
    let answerLimits: (v: { stdout: string }) => void = () => {};
    exec.mockImplementation((_gh: string, args: string[]) =>
      args[1] === "rate_limit"
        ? new Promise((r) => {
            answerLimits = r;
          })
        : Promise.reject(Object.assign(new Error("x"), { stderr: "secondary rate limit" })),
    );
    await expect(runGh(["api", "graphql"], { use: "poll" })).rejects.toThrow();
    answerLimits({ stdout: JSON.stringify({ core: { used: 1, limit: 5000, reset } }) });
    await vi.waitFor(() => expect(ghCallsLastHour()).toBe(2));
    await new Promise((r) => setTimeout(r, 0));
    expect(ghPace()).toBe("paused");
  });

  it("reads the rate limit beside a poll and slows down past 80%", async () => {
    const reset = Math.ceil(Date.now() / 1000) + 600;
    exec.mockImplementation(async (_gh: string, args: string[]) => ({
      stdout:
        args[1] === "rate_limit"
          ? JSON.stringify({
              core: { used: 10, limit: 5000, reset },
              graphql: { used: 4200, limit: 5000, reset },
            })
          : "[]",
    }));
    await runGh(["api", "graphql"], { use: "poll" });
    await vi.waitFor(() => expect(ghPace()).toBe("slow"));
  });
});
