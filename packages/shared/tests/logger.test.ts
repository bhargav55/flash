import { describe, expect, it } from "vitest";
import { createLogger } from "@flash/shared";

describe("@flash/shared createLogger", () => {
  it("writes structured JSON lines and supports child fields", () => {
    const out: string[] = [];
    const err: string[] = [];
    const log = createLogger({ role: "planner" }, { out: (l) => out.push(l), err: (l) => err.push(l) });

    log.info("hello", { n: 1 });
    log.error("boom");
    log.child({ pr: 7 }).info("scoped");

    const first = JSON.parse(out[0]);
    expect(first).toMatchObject({ level: "info", msg: "hello", role: "planner", n: 1 });
    expect(typeof first.ts).toBe("string");

    expect(JSON.parse(err[0])).toMatchObject({ level: "error", msg: "boom", role: "planner" });
    expect(JSON.parse(out[1])).toMatchObject({ msg: "scoped", role: "planner", pr: 7 });
  });
});
