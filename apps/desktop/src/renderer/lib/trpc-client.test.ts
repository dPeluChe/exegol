import { describe, expect, it, vi } from "vitest";
import { afterCall, trpcInvoke, unwrapIpcError } from "./trpc-client";

describe("unwrapIpcError", () => {
  it("drops Electron's wrapper and gives back the tRPC code", () => {
    const err = unwrapIpcError(
      new Error("Error invoking remote method 'trpc': CONFLICT: Already in Exegol as 'Argos'"),
    );
    expect(err).toMatchObject({ message: "Already in Exegol as 'Argos'", code: "CONFLICT" });
  });

  it("strips an error class name without making it a code", () => {
    const err = unwrapIpcError(new Error("Error invoking remote method 'trpc': Error: boom"));
    expect(err).toMatchObject({ message: "boom" });
    expect(err).not.toHaveProperty("code");
  });

  it("leaves other errors as they are", () => {
    const plain = Object.assign(new Error("Capability denied: x"), { code: "FORBIDDEN" });
    expect(unwrapIpcError(plain)).toBe(plain);
    expect(unwrapIpcError("text")).toBe("text");
  });
});

describe("afterCall", () => {
  it("runs after a successful call to a named path only", async () => {
    const invoke = vi.fn(async (path: string) => {
      if (path === "x.fail") throw new Error("no");
      return 1;
    });
    vi.stubGlobal("window", { api: { trpc: { invoke } } });
    const run = vi.fn();
    afterCall(["x.ok", "x.fail"], run);
    await trpcInvoke("x.ok");
    await trpcInvoke("x.other");
    await expect(trpcInvoke("x.fail")).rejects.toThrow("no");
    expect(run).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
