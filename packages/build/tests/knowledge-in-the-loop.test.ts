import { describe, expect, it } from "vitest";
import type { AgentRequest, AgentResult, AgentRunner } from "@flash/agent-runner";
import type { ChangedFile, Review } from "@flash/github";
import { MockGitHubClient } from "@flash/github";
import { createLogger } from "@flash/shared";
import { planPath } from "@flash/runtime";
import type { Workspace } from "@flash/runtime";
import {
  PlannerService,
  ReviewerService,
  noopKnowledgeProvider,
  renderKnowledgeContext,
  type KnowledgeContextProvider,
} from "@flash/build";

const silent = createLogger({}, { out: () => {}, err: () => {} });
const added = (path: string): ChangedFile => ({ path, status: "added" });

const result = (structured: unknown): AgentResult => ({
  text: "",
  structured,
  numTurns: 1,
  costUsd: 0,
  durationMs: 1,
});

const capturingRunner = (structured: unknown) => {
  const calls: AgentRequest[] = [];
  const runner: AgentRunner = async (req) => {
    calls.push(req);
    return result(structured);
  };
  return { runner, calls };
};

const fakeWorkspace = (): Workspace => ({
  async prepareExisting() {
    return { dir: "/tmp/clone" };
  },
  async runTests() {
    throw new Error("not used");
  },
  async hasChanges() {
    return false;
  },
  async currentSha() {
    return "sha";
  },
  async commitAll() {},
  async push() {},
  async cleanup() {},
});

const provider = (sourcePath: string): KnowledgeContextProvider => ({
  async contextForPrd() {
    return { sources: [{ sourcePath, sourceType: "source_code", excerpt: "review pins commitId === headSha" }] };
  },
  async contextForReview() {
    return { sources: [{ sourcePath, sourceType: "plan", excerpt: "acceptance: SHA-pinned reviews" }] };
  },
});

const planned = {
  outcome: "planned",
  decisions: ["d"],
  phases: [{ name: "p", whatToBuild: "x", acceptanceCriteria: ["a"] }],
};

describe("renderKnowledgeContext", () => {
  it("returns an empty string when there are no sources", () => {
    expect(renderKnowledgeContext({ sources: [] })).toBe("");
  });

  it("renders a heading + numbered sources", () => {
    const block = renderKnowledgeContext({ sources: [{ sourcePath: "src/reviewer.ts", excerpt: "pin to SHA" }] });
    expect(block).toContain("# Retrieved repository context");
    expect(block).toContain("[1] src/reviewer.ts");
    expect(block).toContain("pin to SHA");
  });
});

describe("planner knowledge injection", () => {
  it("prepends retrieved repository context to the planning prompt when the provider returns sources", async () => {
    const gh = new MockGitHubClient();
    gh.seed({ headRef: "feature/x", body: "PRD body", changedFiles: [added("prds/x.md")] });
    const { runner, calls } = capturingRunner(planned);

    await new PlannerService(gh, runner, fakeWorkspace(), "m", silent, provider("src/reviewer.ts")).runOnce();

    expect(calls).toHaveLength(1);
    expect(calls[0].prompt).toContain("# Retrieved repository context");
    expect(calls[0].prompt).toContain("src/reviewer.ts");
    // The PRD still follows the injected context.
    expect(calls[0].prompt).toContain("# PRD (`prds/x.md`)");
    expect(calls[0].prompt.indexOf("# Retrieved repository context")).toBeLessThan(
      calls[0].prompt.indexOf("# PRD"),
    );
  });

  it("leaves the planning prompt unchanged with the default no-op provider", async () => {
    const gh = new MockGitHubClient();
    gh.seed({ headRef: "feature/x", body: "PRD body", changedFiles: [added("prds/x.md")] });
    const { runner, calls } = capturingRunner(planned);

    await new PlannerService(gh, runner, fakeWorkspace(), "m", silent, noopKnowledgeProvider).runOnce();

    expect(calls[0].prompt).not.toContain("# Retrieved repository context");
    expect(calls[0].prompt.startsWith("# PRD")).toBe(true);
  });
});

describe("reviewer knowledge injection", () => {
  const seedReview = (gh: MockGitHubClient, reviews: Review[] = []) =>
    gh.seed({
      headRef: "feature/x",
      headSha: "head1",
      changedFiles: [added("prds/x.md"), added(planPath("x")), added("src/x.ts")],
      reviews,
    });

  it("prepends repository context to the review prompt when the provider returns sources", async () => {
    const gh = new MockGitHubClient();
    seedReview(gh);
    const { runner, calls } = capturingRunner({ decision: "approve", summary: "ok", findings: [] });

    await new ReviewerService(gh, runner, "m", silent, provider("plans/x.md")).runOnce();

    expect(calls).toHaveLength(1);
    expect(calls[0].prompt).toContain("Repository context (architecture, plan, related code)");
    expect(calls[0].prompt).toContain("plans/x.md");
    expect(calls[0].prompt).toContain("# Pull request #");
  });
});
