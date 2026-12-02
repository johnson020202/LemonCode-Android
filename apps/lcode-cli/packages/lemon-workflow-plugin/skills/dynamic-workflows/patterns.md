# Dynamic workflow patterns

A catalogue of orchestration shapes. Each entry states when the shape is right, then shows
it written correctly. Interfaces are elided where they are obvious — your script must
define every type it names.

The snippets here are **fragments, not runnable scripts**: they name types and subagents that
the surrounding prose leaves to you. Complete scripts live in `examples.md`.

For the API surface itself, read the `CreateWorkflow` tool description. For the reasoning
behind these choices, read `SKILL.md`.

---

## 1. Fan-out / fan-in over a glob

**When:** the same independent question about every file in a set, and you want them
answered at once.

```ts
phase("Find the files to audit");
const paths = await files.glob("src/**/*.ts");
log(`fanning out over ${paths.length} files`);

phase("Security-audit each file independently");
const verdicts = await Promise.all(
  paths.map((p) =>
    agent(`auditor-${p}`).ask<Verdict>(`Security-review ${p}. Report only real issues.`),
  ),
);

phase("Report the files that failed");
return verdicts.filter((v) => !v.approved).map((v) => ({ path: v.path, reason: v.reason }));
```

A fresh subagent per path is the point: the questions are unrelated, so there is nothing to
share and everything to parallelize. Do not hoist `agent(...)` above the `map`.

The name carries the path because subagent names must be unique within a run: `agent("auditor")`
inside the `map` would create one subagent per file all claiming the same name, which is rejected
at compile time. `` `auditor-${p}` `` is also what lets a revised re-run (`AmendWorkflow`) keep
the verdicts for files whose question did not change. Anonymous — `agent()` — is legal too,
and starts every file with an empty context.

**Narrow before you fan out.** A glob over a large repository is a large fan-out. If only
some files can possibly matter, find them first:

```ts
const hits = await files.grep("dangerouslySetInnerHTML", "src/**/*.tsx");
const paths = [...new Set(hits.map((h) => h.path))];
```

`files.grep` rejects rather than truncating when it overruns its cap, so a pattern that is
too broad fails loudly instead of handing you a partial file list to fan out over.

---

## 2. Changed-file review sweep

**When:** reviewing work in progress rather than the whole tree.

```ts
phase("Find the work in progress");
let paths: string[];
try {
  paths = await git.changedFiles("origin/main");
} catch {
  paths = await files.glob("src/**/*.ts");
}

phase("Review each changed file for bugs");
const reviews = await Promise.all(
  paths.map((p) => agent(`reviewer-${p}`).ask<Review>(`Review ${p} for correctness bugs.`)),
);
```

Every `git` call rejects outside a repository or with no `git` available, so the `try`/`catch`
with a `files.glob` fallback is the idiom, not defensive padding.

When the reviewer needs the change rather than the file, hand it the diff — but per path, so
no single prompt carries the whole changeset:

```ts
const perFile = await Promise.all(
  paths.map(async (p) => {
    const patch = await git.diff("origin/main", p);
    return agent(`reviewer-${p}`).ask<Review>(`Review this change to ${p}:\n\n${patch}`);
  }),
);
```

`git.diff` is capped and rejects rather than truncating, so narrow it to a path when the
whole-workspace diff would be large.

Then confirm before you report — per file, as each review lands, not after all of them. The
reviewer that raised a finding does not get to confirm it — a subagent asked to check its own
work grades generously — so each finding goes to a fresh confirmer that reproduces it from the
evidence alone and is told not to fix anything. Chaining the confirmers inside the same
callback means the slowest reviewer holds up only its own file:

```ts
phase("Review each changed file and confirm its findings as they land");
const confirmed = (
  await Promise.all(
    paths.map(async (p) => {
      const review = await agent(`reviewer-${p}`).ask<Review>(`Review ${p} for correctness bugs.`);
      return Promise.all(
        review.findings.map(async (finding, index) => {
          const check = await agent(`confirmer-${p}-${index}`).ask<Confirmation>(
            `Reproduce this finding from its evidence alone. Do not edit any file.\n${JSON.stringify(finding)}`,
          );
          const reported = { ...finding, status: check.reproduced ? "verified" : "unconfirmed" };
          report(reported);
          return reported;
        }),
      );
    }),
  )
).flat();
```

What fails confirmation is kept and labelled, not dropped. The review fan-out above and this
one are the same shape written twice for exposition; in a real script write only this one.

---

## 3. Planner ↔ reviewer loop

**When:** the first attempt at something is rarely right, and a critic can say why.

```ts
const planner = agent("planner", "You write concrete, minimal implementation plans.");
const reviewer = agent(
  "reviewer",
  "You find the flaw in a plan. Approve only when you cannot. You never edit files.",
);

let feedback = "none";
for (let round = 0; round < 5; round++) {
  phase("Draft a plan for the change");
  const plan = await planner.ask<Plan>(`Plan the change. Previous critique: ${feedback}`);
  phase("Critique the plan until it holds");
  const review = await reviewer.ask<Review>(`Critique this plan:\n${JSON.stringify(plan)}`);
  if (review.approved) return plan;
  log(`round ${round + 1} rejected: ${review.feedback}`);
  feedback = review.feedback;
}
```

Both subagents are created **once, outside the loop**. That is what makes the loop cheap: each
keeps its accumulated context across rounds, so the planner remembers what it already tried
and the reviewer remembers what it already objected to. Creating them inside the loop throws
that away every round and pays full price for it.

The reviewer's persona says it never edits files: that is what keeps it critiquing the plan
instead of quietly "fixing" it. When critiquing the plan is reading a string, it simply never
opens a file; when the plan is about code, tell it to read the code — a reviewer that has not
opened the files can only judge whether the plan is coherent, not whether it is right.

By the last round the persistent reviewer is anchored on its own earlier objections. Put the
final plan in front of eyes that have seen nothing else, and ask for failures rather than
approval:

```ts
phase("Independent review of the final plan");
const second = await agent(
  "independent-reviewer",
  "You review plans and never edit files.",
).ask<Review>(
  `You have not seen this plan before. Read it against the codebase. What would break it, and what is missing?
${JSON.stringify(plan)}`,
);
if (!second.approved) feedback = second.feedback;
```

---

## 4. Judge panel: independent, or calibrated

**When:** a finding needs a second opinion. Two shapes, and the difference matters.

**Independent** — N fresh contexts, each blind to the others. Use for a majority vote,
where correlated judges would defeat the purpose:

```ts
phase("Judge the finding from three angles");
const votes = await Promise.all(
  ["correctness", "security", "does-it-reproduce"].map((lens) =>
    agent(`judge-${lens}`).ask<Verdict>(
      `Judge this finding through the ${lens} lens. Try to refute it:\n${claim}`,
    ),
  ),
);
const survives = votes.filter((v) => !v.refuted).length >= 2;
```

Giving each judge a distinct lens beats three identical refuters: diversity catches failure
modes that redundancy cannot.

**Calibrated** — one context that sees every item, so its verdicts are consistent with each
other. Use for ranking and severity, where "high" has to mean the same thing twice:

```ts
phase("Rank every finding on one scale");
const triage = agent("triage", "You rank findings on one consistent scale across a whole batch.");

const ranked: Ranked[] = [];
for (const finding of findings) {
  ranked.push(await triage.ask<Ranked>(`Rank: ${JSON.stringify(finding)}`));
}
```

The `for`/`await` is deliberate here — asks on one subagent queue FIFO anyway, so writing it as
a `Promise.all` would only hide the serialization, not remove it.

A queue is not a barrier, though. The calibrated subagent does not need the whole batch in
hand before it starts: feed it each item as the stage before produces it (from inside that
stage's fan-out callback, SKILL.md §11) and its verdicts stay consistent while the pipeline
keeps moving.

Either way, a judge's verdict is a judgement, not a reproduction: a finding that survived the
panel still enters the report as `unconfirmed` unless a confirmer or a `world.run` check
reproduced it.

---

## 5. Loop until approved, with a real escape

**When:** a bounded loop that must still return something useful when it runs out of rounds.

```ts
let best: Attempt | undefined;
for (let round = 0; round < 6; round++) {
  phase("Attempt the fix");
  const attempt = await worker.ask<Attempt>(
    `Attempt the fix. Prior failure: ${lastError ?? "none"}`,
  );
  phase("Check whether it actually passes");
  const check = await checker.ask<Check>(`Does this pass? ${JSON.stringify(attempt)}`);
  if (check.passed) return { attempt, rounds: round + 1, converged: true };
  best = attempt;
  lastError = check.reason;
}
return { attempt: best, rounds: 6, converged: false };
```

Return the shape that says **whether it converged**, not just the result. A caller that
cannot tell "approved on round two" from "gave up after six" will treat the second as the
first. Never let the loop fall off the end returning nothing.

---

## 6. Staged pipeline with typed handoff

**When:** each stage narrows or transforms what the next one works on.

```ts
phase("Survey which modules touch auth");
const survey = await agent("surveyor").ask<Survey>("List the modules that touch auth.");
log(`${survey.modules.length} modules in scope`);

phase("Analyse each module for auth bypasses");
const analyses = await Promise.all(
  survey.modules.map((m) =>
    agent(`analyst-${m.path}`).ask<Analysis>(
      `Analyse ${m.path} for auth bypasses. Purpose: ${m.purpose}`,
    ),
  ),
);

phase("Write the findings up for the engineer who fixes them");
const synth = agent("synthesist", "You write findings up for an engineer who will fix them.");
return synth.ask<Writeup>(`Write these up, deduplicated:\n${JSON.stringify(analyses)}`);
```

Each stage's result is the next stage's input, and the type argument is what makes the
handoff safe — `survey.modules.map` only compiles because `Survey` says what came back.

Note the shape of the last call: a single synthesis subagent gets everything at once, because
deduplicating across findings is exactly the job that needs to see all of them. Do not
parallelize a stage whose whole purpose is cross-item comparison.

The converse holds too. The analysis stage maps one to one onto the survey's modules, so if a
per-module check followed it, that check would belong inside the same callback as the
analysis — not behind a second `Promise.all` (shape 10). Reserve the barrier for the stage
that needs everyone.

---

## 7. Bounded discovery

**When:** the work has no natural size — "find the bugs" rather than "check these twelve
files."

```ts
const MAX_ROUNDS = 6;
const found: Bug[] = [];
const seen = new Set<string>();

for (let round = 1; round <= MAX_ROUNDS; round++) {
  phase("Hunt for bugs not already found");
  const batch = await agent("hunter").ask<Bugs>(
    `Find bugs not already in this list: ${JSON.stringify([...seen])}`,
  );
  const fresh = batch.bugs.filter((b) => !seen.has(`${b.path}:${b.line}`));
  if (fresh.length === 0) break; // dry: stop, the remaining rounds would only repeat

  for (const bug of fresh) {
    seen.add(`${bug.path}:${bug.line}`);
    report(bug);
    found.push(bug);
  }
  log(`${found.length} found after round ${round}`);
}
return found;
```

Two guards, and you need both: the round cap keeps the loop from running forever when the
hunter keeps finding things, and the dry check stops it once the hunter stops finding anything
new. The cap is a knob you pick and amend in the script — the harness enforces no node limit,
so a loop without one only ends when the user cancels the run. Deduplicate against everything
**seen**, not against everything kept — dedup against the kept list makes rejected findings
reappear every round and the loop never converges.

---

## 8. Salvage by report

**When:** always, in any run long enough to fail partway.

```ts
// Wrong: forty tasks of work, and a failure on task twelve returns nothing.
const results: Result[] = [];
for (const item of items) results.push(await worker.ask<Result>(`Handle ${item.id}`));
return results;

// Right: each result is published the moment it exists.
phase("Handle each item and publish as it lands");
const results: Result[] = [];
for (const item of items) {
  const result = await worker.ask<Result>(`Handle ${item.id}`);
  report(result);
  results.push(result);
}
return results;
```

Reported items are delivered with the completion notification on errored and stopped runs
as well as successful ones, and they are recorded, so a resumed run does not re-emit them.
The return value only survives if the script reaches its `return`; reported items survive
regardless. Report findings, not chatter — there is a per-run item cap, and overrunning it
fails the run.

The same call can feed a picture. Tag the item with a preset artifact id —
`report(result, "progress")` — and it lands both in the run's results and on the chart,
table, metrics or board of that name, live as the loop goes (SKILL.md §10).

A `try`/`catch` around a single task turns one **logic** failure — a subagent result that
failed validation, a gate that did not pass, a world read over its cap, an artifact publish
whose file is missing — into a partial result instead of a dead run. It is not for provider
errors: model-side errors never reach the script. Transient ones (rate limits, overload,
network errors, timeouts, unknown provider errors) are retried by the runtime without limit;
deterministic ones (sign-in expired, model not in the plan, quota cap) stop the whole run as
`stopped` so the user can fix the cause and resume it. A retry loop around an ask for their
sake is dead code. The one model-adjacent error a script can catch is `ContextLimit`: the
ask itself was too large for the model even after compaction, and the fix is a smaller ask.

```ts
for (const item of items) {
  try {
    report(await worker.ask<Result>(`Handle ${item.id}`));
  } catch (error) {
    log(`skipped ${item.id}: ${String(error)}`);
  }
}
```

---

## 9. Gated verifier loop (world.run)

**When:** the stopping condition is machine-checkable — a build, a proof checker, a test
suite — and a subagent's claim of success is not worth trusting.

```ts
const prover = agent("prover", "You repair the proof. Fix exactly what the checker reports.");

phase("Write the first proof attempt");
await prover.ask<Attempt>(`Prove the open theorem in ${FILE}.`);
let clean = false;
for (let round = 1; round <= 8; round++) {
  phase("Check the file with the fast checker");
  const check = await world.run("lake", ["env", "lean", FILE], { timeoutMs: 600_000 });
  clean = check.exitCode === 0 && !check.stderr.includes("sorry");
  if (clean) break;
  log(`round ${round}: checker rejected`);
  phase("Repair what the checker rejected");
  await prover.ask<Attempt>(`The checker rejected the file:\n${check.stderr}\nRepair ${FILE}.`);
}
if (!clean) return { proved: false };

phase("Build the whole project once before handing over");
const build = await world.run("lake", ["build"], { timeoutMs: 1_800_000 });
return { proved: build.exitCode === 0 };
```

The subagent does the open-ended work; the script does the judging, and the judgment is not
delegable. `world.run` executes the checker for real, so "verified" is never a claim — only
an exit code. A nonzero exit is a **value**, which is why the loop reads `check.exitCode`
and feeds `check.stderr` forward instead of catching anything; rejections are reserved for
the world failing to answer (spawn failure, timeout, output over the cap), and a
`try`/`catch` around the call is how a script chooses a fallback for those.

Two tiers, and the difference is the whole point. The per-file checker is the fast tier: it
answers in seconds, so it drives the rounds. It is not the verdict — `lake env lean` exits
0 on a proof that still says `sorry` and only warns on stderr, which is why the loop reads
stderr too. The whole-project build is the strong tier: it is what the request was about,
and it runs once at the end even though the fast tier already said yes. Pick both tiers by
reading the repository — the README's "run this to verify" line, the `Makefile`, the
`package.json` scripts — never from habit; the strongest check the repository offers for
what the user asked is the one that decides (SKILL.md §5).

The command name is a compile-time literal by rule — the user approves the script's command
set at confirmation — so interpolate paths, flags and round numbers into the **args**,
never into the command. Compare shape 5: same loop, but there the checker was a subagent;
prefer this shape whenever a real command can render the verdict.

---

## 10. Per-item pipeline

**When:** two or more stages map one to one — a hunter per file and a confirmer per finding,
a migrator per file and a checker per file — and nothing in the later stage needs to see the
whole earlier stage.

```ts
phase("Hunt for bugs in each file and confirm them as they are found");
const confirmed = (
  await Promise.all(
    paths.map(async (p) => {
      const hunt = await agent(`hunter-${p}`).ask<Hunt>(`Hunt for correctness bugs in ${p}.`);
      return Promise.all(
        hunt.bugs.map(async (bug, index) => {
          const check = await agent(`confirmer-${p}-${index}`).ask<Confirmation>(
            `Reproduce this bug from its evidence alone. Do not edit any file.\n${JSON.stringify(bug)}`,
          );
          const reported = { ...bug, status: check.reproduced ? "verified" : "unconfirmed" };
          report(reported);
          return reported;
        }),
      );
    }),
  )
).flat();
```

One join, at the end, where the report needs every item. Compare the two-barrier version —
`Promise.all` over the hunters, then `Promise.all` over the confirmers — which starts no
confirmer until the slowest hunter is done and leaves the concurrency slots idle in between.
The cache identity of a revised re-run is unchanged: each subagent is still named and asked in
the same order.

One phase covers the whole pipeline, named for what it does to each item. Do not put a marker
per stage inside the callback: the run has one current phase, and concurrent callbacks
re-entering two markers out of order would stamp each other's steps.

When one item failing should cost one item, catch inside the callback (examples #3) or use
`Promise.allSettled` and read each outcome; a rejection inside a plain `Promise.all` rejects
the join and the siblings with it.

## Authoring reference moved from tool descriptions

The tool retains the compiler API and hard rules. Read these details when useful; no extra preflight is mandatory. EvalWorkflowSnippet is optional, and /lemon submits directly.

Authoring rules:

- Plain TypeScript. Define result types with a plain `interface Foo { ... }` or `type Foo = ...` and pass them as `ask<T>` type arguments.
- Compiled under `strict` (with `noUncheckedIndexedAccess` off): indexing an array or record (`items[i]`) needs no guard. `.find()`, `.match()`, `Map.get()` and optional properties still yield `T | undefined` / `null` and must be guarded before use.
- Never use the `declare` modifier (`declare interface`, `declare const`, ...): the script is compiled inside a function body, where ambient declarations are illegal. (The facade block above uses `declare` because it is the host's ambient API description — do not imitate it; your script defines plain interfaces.)
- No `export` statements either — the workflow's output is its final `return`.
- Top-level `await` and a final `return <value>` are allowed; the returned value is exactly what you receive in the completion notification.
- No `import` statements.
- No Node/web APIs: `process`, `fetch`, `fs` do not exist and fail typechecking.
- `world.run` executes a real command. Its first argument must be a compile-time string literal — the script's command set is shown to the user at confirmation — so interpolate runtime values into the args array, never into the command name. A nonzero exit code comes back as a value (`{ exitCode, stdout, stderr }`), not an exception: branch on `exitCode` for gate checks. Default timeout 300s; override per call with `timeoutMs` (no cap). Spawn failures and timeouts reject; stdout/stderr over 256KB each reject like any other over-cap world read.
- Choose the gate from the repository, not from habit: before writing a `world.run` check, find the checks the project already defines (package.json scripts, a Makefile, CI, the README's verify command) and let the strongest one the request implies decide the exit. A fast unit suite may drive a loop's rounds, but the integration suite, end-to-end suite or bench that actually decides the request runs at least once before the final `return`, with the `timeoutMs` it needs. A check that exists and was skipped is not `notCovered`; it is unverified work, and the report must say so.
- Verify in proportion to what a wrong claim costs: findings the user will act on as fact get an independent confirmer or a deciding `world.run`; a `world.run` that already decided needs no confirmer on top; creative or subjective output gets at most one independent read; a suite the script runs as a gate is run once, by the script — say so in the asks so subagents do not each run it again.
- Give each non-trivial ask one deliverable, input paths, allowed/excluded scope and a stop condition; return narrow evidence/contracts or blockers, not guessed completion. Do not bundle investigation, interface decisions, implementation and final acceptance into one ask.
- Start independent read-only investigations before awaiting a broad design; declaring an actor does not enqueue work. Await real contract/safety dependencies before implementation, use a single writer for shared files, and preserve same-actor FIFO. The skill carries examples.
- Join with `Promise.all` only where the next step needs every item. Chain per-item work and checks as each input lands; join once before final integration checks after all relevant writes finish.
- Choose bounded root execution for a small task, sequential slices for real dependencies/shared writes, and parallel lanes only where independence is established. Verify the final integrated workspace after all relevant writes settle; a branch's passing check or a cached world.run is historical evidence, not a current integration verdict. Keep command gates centralized and do not add fixed roles or extra reviewers when the deciding command already covers the requirement.
- Optionally test uncertain fixed logic with EvalWorkflowSnippet when useful; /lemon submits directly: it runs a snippet against the same compiler and world-read path, and a passing snippet pastes into the workflow verbatim.
- The workflow's final `return` is the report the main agent hands back. Return a report shape — a conclusion, findings with their evidence and whether each was confirmed, what was verified and how, what was not covered — rather than a bare array. The dynamic-workflows skill carries the interface to copy.
- Publish what the user should see with `artifact.*`: a file a subagent wrote (`await artifact.file("book", "out/book.pdf", {title, primary: true})`, workspace-relative, copied at publish time, same id again = new version), a markdown you composed, or a dashboard declared once at the top (`artifact.chart("perf", {x, y})`) and fed by `report(item, "perf")`. When a run publishes more than one, mark the deliverable `primary: true` (one id per run) so the card and the run pane lead with it. Ids and the report tag are compile-time literals. Publishing rejects catchably when the file is missing or too large — that is the moment to hand the gap back to a subagent.
- The final `return` stays the model-facing result; artifacts are the user-facing deliverable. Never put the same content in both.
- Model-side errors never reach the script. Rate limits, concurrency limits, overload, network errors, timeouts and unknown provider errors are retried by the runtime without limit while it adapts the fan-out to what the provider accepts; a deterministic one (expired sign-in, model not in the plan, quota cap, invalid request) stops the whole run as `stopped` so the user can fix the cause and resume it — the script is never told. So do not write retry loops or `try`/`catch` for provider errors. Reserve `try`/`catch` and retry loops for logic failures — a subagent result that failed validation, a gate that did not pass, a world read over its cap, an artifact publish whose source file is missing, or a `ContextLimit` (the ask was too large for the model's context even after compaction: split the work or send less).
- How many subagents work at once is the runtime's decision, not the script's. Do not design around it, and set the `max_concurrency` field only when the user asks to limit parallelism — never in response to provider errors.
- The workflow's subagents run on the session model unless the `subagent_model` field says otherwise. Set it only when the user asks for the subagents to run on a specific model; you (the main agent) stay on the session model either way. ListModels lists what this host has configured.
- On diagnostics, edit the file the result names and call the tool again with `path`; never paste the script a second time.

Phases — required in every script, not optional:

- Cover the whole script with `phase("...")` markers, one at the head of each stage, top to bottom. The confirmation graph the user approves draws one node per phase; without markers they get one card per step and no story. That graph is the user's entire experience of a workflow — supplying phases is part of writing one.
- Name each phase for the user, in the language the user is speaking in this session: a short natural phrase saying what this stage accomplishes ("Research each changed file in parallel", "汇总并产出最终报告"). Orchestration vocabulary the user never chose — "fan-out", "gate", "aggregate" — is not a phase name; the user approves stages by what they do. Say it the way you would tell a colleague what is happening: "Check that the tests still pass" / "确认测试仍然通过", not "Gate: test verification" / "执行测试验证任务".
- Mechanics: the name must be a compile-time string literal (no interpolation), and the call must be a standalone statement — the marker claims the rest of its enclosing block, nested blocks and inlined helper calls included, so a marker inside an `if` covers that branch only. Two markers with the same name are one phase, which is how a retry loop stays two nodes instead of per-round sprawl.
- Every phase must contain at least one subagent `ask` or one `world.run`. A phase is a stage the user can watch progress through; plain script logic between two asks — reading `args`, shaping a prompt, building the final `return` — runs in a flash and shows no progress, so it is not a stage. Fold that logic into the phase before or after it. Do not open a phase for the setup at the top or the `return` at the bottom.

Subagent names:

- The confirmation graph draws one card per subagent, and the card text is the name you pass to `agent("...")`. Write it for the user, in the language the user is speaking in this session: a short concrete phrase saying what that subagent does in this script ("代码评审员", "Benchmark runner") — the way a colleague would refer to that role. A variable-style token or a number ("w1", "planner_2", "节点3", "子代理A") says nothing to the user.
- A name is also an identity: it must be unique within the run, and a revised re-run matches its cached results by it. Keep names stable across revisions of the same script, and give duplicates in a loop their own computed names (see the facade).

### Saving reusable scripts

Save a dynamic-workflow script so it can be run again later by name. The required `scope` field decides where it lives. Project definitions go in `.lcode/workflows/<name>.dwf.ts`, committed with the repository like any other source file and visible only inside it. Global definitions go in `~/.lcode/workflows/<name>.dwf.ts` and are available from every project on this machine. Run either with CreateWorkflow's `saved` source; discover them with ListSavedWorkflows.

When to call it — read this before you call it:

- NEVER call this tool unsolicited. Saving writes a file into the user's repository; that is their decision, not yours.
- When a workflow you just built looks reusable, SUGGEST it in prose first — one sentence naming what you would save and why — and then stop and wait. Call SaveWorkflow only after the user agrees.
- If the user asks directly ("save this workflow", "保存这个工作流"), that is agreement: call it.
- A workflow is worth suggesting when it would plausibly be run again with different inputs. A one-off script tailored to a single question is not; suggesting it wastes the user's attention and clutters the project.

File format:

- The saved file is valid TypeScript: a `/* lcode-workflow` block comment carrying YAML metadata, followed by the script verbatim.
- `description` is required and shows up wherever the workflow is listed. `whenToUse` is optional guidance for whoever picks a workflow later — write it for a reader who has not seen this conversation.
- `script_path` saves a working draft without re-emitting it: pass the file a CreateWorkflow or AmendWorkflow result named instead of `script`, and its body is what gets saved (a `/* lcode-workflow` block in that file is dropped — the metadata comes from the fields here).
- Saving over an existing name REPLACES that workflow. The confirmation window tells the user whether this is a new file or an overwrite, so pick the name deliberately: reuse it to update a workflow, choose a new one to add a variant.

Arguments:

- Declare `args` when the workflow should be reusable with different inputs — a PR number, a directory, a depth. Each declaration gives a `type` (`string`, `number`, `boolean`, or `json` for anything else), and optionally a `description`, `required: true`, and a `default`.
- Declared arguments are the workflow's calling convention: whoever runs it later must supply them, and CreateWorkflow validates the call against this declaration (unknown keys, missing required values and wrong types are rejected) before anything runs.
- Declare exactly the values that would change between runs, and no more. Every declared argument is one more thing a future caller has to get right.
