import { describe, expect, it, vi } from "vitest";
import { createPtyWriteQueue } from "./pty-write-queue";

type Done = (err: NodeJS.ErrnoException | null, written: number) => void;
const failure = (code: string) => Object.assign(new Error(code), { code });

/** A descriptor that answers each write with the next of `answers`, then takes everything */
function queueOver(answers: (number | string)[]) {
  const got: string[] = [];
  const dropped = vi.fn();
  const writeFd = (_fd: number, buf: Buffer, _o: number, _l: number, _p: null, done: Done) => {
    const answer = answers.shift() ?? buf.length;
    if (typeof answer === "string") return done(failure(answer), 0);
    got.push(buf.subarray(0, answer).toString());
    done(null, answer);
  };
  const send = createPtyWriteQueue(() => ({ fd: 9, write: () => {} }), dropped, writeFd as never);
  return { send: (text: string) => send(Buffer.from(text)), got, dropped };
}

describe("createPtyWriteQueue", () => {
  it("waits out a full buffer and a short write, losing nothing", async () => {
    const q = queueOver(["EAGAIN", 2, "EWOULDBLOCK"]);
    q.send("hello");
    q.send(" world");
    await vi.waitFor(() => expect(q.got.join("")).toBe("hello world"));
    expect(q.dropped).not.toHaveBeenCalled();
  });

  it("says how much it dropped on any other error, and takes input again", async () => {
    const q = queueOver(["EAGAIN", "EIO"]);
    q.send("abc");
    q.send("de");
    await vi.waitFor(() => expect(q.dropped).toHaveBeenCalledWith("EIO", 5));
    q.send("again");
    expect(q.got).toEqual(["again"]);
  });

  it("reports a failed write without a descriptor too", () => {
    const dropped = vi.fn();
    const send = createPtyWriteQueue(
      () => ({
        fd: null,
        write: () => {
          throw new Error("closed");
        },
      }),
      dropped,
    );
    send(Buffer.from("abc"));
    expect(dropped).toHaveBeenCalledWith("unknown", 3);
  });

  it("reports what was waiting when the terminal went away", async () => {
    const dropped = vi.fn();
    let alive = true;
    const full = (_f: number, _b: Buffer, _o: number, _l: number, _p: null, done: Done) => {
      alive = false;
      done(failure("EAGAIN"), 0);
    };
    createPtyWriteQueue(
      () => (alive ? { fd: 9, write: () => {} } : null),
      dropped,
      full as never,
    )(Buffer.from("abc"));
    await vi.waitFor(() => expect(dropped).toHaveBeenCalledWith("PTY_GONE", 3));
  });
});
