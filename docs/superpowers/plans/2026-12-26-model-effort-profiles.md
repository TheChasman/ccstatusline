# Model Effort Profiles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Discover and persist Factory model effort scales, resolve Factory's live session effort, and colour active efforts by their position in the model's scale.

**Architecture:** A focused Droid utility parses local CLI help into a versioned per-model JSON cache and reads the current Factory session settings. Thinking Effort consumes those synchronous APIs, retaining live status JSON priority and the canonical colour fallback when no profile exists. The Model widget and its purple-on-black Core cost colours remain untouched.

**Tech Stack:** TypeScript, Bun/Vitest, Node.js filesystem and `execFileSync`, existing `withCacheLock`.

**Spec:** `docs/superpowers/specs/2026-12-26-model-effort-profiles-design.md`

## Global Constraints

- Work only in `.worktrees/model-effort-profiles` on `cccstatusline/model-effort-profiles`; commit through `agent-dispatch gate-status`.
- Write behaviour tests before implementation and run only the focused test files plus `bun run lint`; no full suite unless separately authorised.
- Use `droid exec --help` through `execFileSync` with a five-second timeout, never a shell, network request or model invocation.
- Cache and session I/O are best effort and must never break rendering.
- Do not change `src/widgets/Model.ts` or model cost colours.
- Do not add dependencies, change settings migrations, or alter custom level-colour behaviour.

## Review Focus

- Malformed cache or CLI help: ignore it safely and use the legacy colour map (Task 1 malformed-input test).
- Unavailable CLI or failed persistence: retain output and avoid throwing (Task 1 failure test).
- Stale Factory session whose model differs: do not import its effort or Claude's setting (Task 2 mismatch test).
- A current level absent from a persisted profile: use the canonical fallback (Task 2 fallback test).
- `off`, `none` and `auto`: remain grey and never consume an active ramp position (Task 2 inactive-level test).

---

### Task 1: Droid profile discovery and persistence

**Files:**
- Create: `src/utils/droid-efforts.ts`
- Test: `src/utils/__tests__/droid-efforts.test.ts`

**Interfaces:**
- Consumes: `withCacheLock(cachePath: string, fn: () => void): void`.
- Produces: `getDroidModelEffortLevels(modelId: string, deps?: DroidEffortDeps): readonly string[] | undefined`.
- Produces: `DroidEffortDeps { cachePath: string; probe: () => string }` for deterministic tests.
- Cache: `{ version: 1, entries: { [modelId]: { efforts: string[] | null, source: 'droid-help' | 'owner' } } }`; `null` is a remembered unsuccessful/unknown probe.

- [ ] **Step 1: Write failing parser and first-use tests**

Use a representative help fixture containing Available Models and Model details for `kimi-k3` (`off, low, high, max`) and `gemini-3.1-pro-preview` (`low, medium, high`). Assert the returned arrays preserve provider order. With a temp `cachePath` and a probe spy, assert the first call probes once and persists `source: 'droid-help'`, and the second call returns the same levels without probing.

- [ ] **Step 2: Write failing negative-persistence and resilience tests**

Assert an unlisted model persists `efforts: null`, returns `undefined`, and does not probe again. Cover a throwing probe, malformed JSON, malformed cache entries and malformed help: no call throws, and no valid cached profile is overwritten by malformed data. Assert a cache read/write failure returns `undefined` rather than escaping.

- [ ] **Step 3: Run the tests to verify they fail**

Run: `bun test src/utils/__tests__/droid-efforts.test.ts`
Expected: FAIL because `../droid-efforts` does not exist.

- [ ] **Step 4: Implement the Droid profile utility**

Resolve the default cache path on every call as `~/.config/ccstatusline/model-efforts.json`. Parse model IDs from Available Models and join them by display name to Model details' supported lists. Probe with `execFileSync('droid', ['exec', '--help'], ...)`. Read and merge valid entries under `withCacheLock`, write one stable `.tmp` file followed by rename, and clean up best effort. Return `undefined` for both unknown and failed lookups; use the persisted null entry only to suppress another probe.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `bun test src/utils/__tests__/droid-efforts.test.ts`
Expected: all Droid effort utility tests PASS.

- [ ] **Step 6: Commit Task 1**

Stage only `src/utils/droid-efforts.ts` and its test. Commit through `agent-dispatch gate-status --repo /Users/chasnewport/Projects/Cccstatusline --plan model-effort-profiles` with message `feat: persist Droid model effort profiles` and the required Factory co-author trailer.

### Task 2: Factory effort resolution and positional traffic lights

**Files:**
- Modify: `src/utils/droid-efforts.ts`
- Modify: `src/widgets/ThinkingEffort.ts`
- Test: `src/utils/__tests__/droid-efforts.test.ts`
- Test: `src/widgets/__tests__/ThinkingEffort.test.ts`

**Interfaces:**
- Consumes: Task 1's `getDroidModelEffortLevels(modelId, deps?)`.
- Produces: `isDroidTranscript(transcriptPath: string | undefined): boolean`, true only for paths inside `.factory/sessions`.
- Produces: `getDroidSessionReasoningEffort(transcriptPath: string | undefined, modelId: string | undefined): string | undefined`.
- Widget fallback: existing canonical `Record<string, CostTier>` remains unchanged when no usable profile/current-level index exists.

- [ ] **Step 1: Write failing Factory session utility tests**

Create a temporary `.factory/sessions/project/session.jsonl` and sibling `session.settings.json` containing `{ model: 'kimi-k3.1-pro', reasoningEffort: 'high' }`. Assert a matching lookup returns `high`; wrong model, absent file, malformed JSON and non-Factory paths return `undefined`.

- [ ] **Step 2: Write failing widget resolution tests**

With Factory status `model.id = 'kimi-k3.1-pro'`, empty `reasoning_effort`, an empty transcript and sibling session effort `high`, assert `Eff: H` even when mocked Claude settings say `medium`. Change the session model and assert `Eff: D`, proving neither stale Factory nor unrelated Claude effort leaks in. Keep all existing Claude fallback tests unchanged.

- [ ] **Step 3: Write failing positional-colour tests**

Mock `os.homedir()` to the test temp directory and seed the cache with an `owner` profile `['low', 'high', 'max']`. For a Factory Kimi context assert Low is green on black, High is amber on black, and Max is red on black with no bold/white background. Add table tests for the one-, two-, four-, five- and six-level ramps from the spec, an inactive `off` test, and a current level missing from its profile using the canonical fallback. Assert the five-level Max burner remains unchanged.

- [ ] **Step 4: Run the focused tests to verify they fail**

Run: `bun test src/utils/__tests__/droid-efforts.test.ts src/widgets/__tests__/ThinkingEffort.test.ts`
Expected: FAIL on Factory session resolution and the three-level High/Max colours.

- [ ] **Step 5: Implement Factory session lookup and widget integration**

Read only the sibling `.settings.json` for an identified Factory transcript and require its `model` to equal the payload model ID. Resolve live status JSON first, then Factory session effort, then transcript; only non-Factory contexts may use Claude settings. For dynamic colours, exclude `off`, `none` and `auto`, find the current level in the persisted provider order, and select these ramps by active count: 1=`red`; 2=`green,red`; 3=`green,orange,red`; 4=`green,purple,orange,red`; 5=`green,purple,orange,red,burner`; 6=`paleBlue,green,purple,orange,red,burner`. Use `getCostColors` and retain the canonical map whenever the profile cannot place the level.

- [ ] **Step 6: Run the focused tests to verify they pass**

Run: `bun test src/utils/__tests__/droid-efforts.test.ts src/widgets/__tests__/ThinkingEffort.test.ts`
Expected: all focused tests PASS, including the original 92 Thinking Effort tests.

- [ ] **Step 7: Commit Task 2**

Stage only the Task 2 source and tests. Commit through `agent-dispatch gate-status --repo /Users/chasnewport/Projects/Cccstatusline --plan model-effort-profiles` with message `feat: colour model efforts by supported scale` and the required Factory co-author trailer.

### Task 3: Documentation and live verification

**Files:**
- Modify: `docs/USAGE.md`
- Modify: `docs/DEVELOPMENT.md`
- Modify: `docs/DESIGN_REGISTER.md`
- Runtime only, never commit: `~/.config/ccstatusline/model-efforts.json`

**Interfaces:**
- Consumes: the completed Task 1 and Task 2 behaviour.

- [ ] **Step 1: Update the user and developer documentation**

Document first-use local Droid interrogation, persistent positive/negative profiles, hidden-model owner seeding, Factory session effort fallback and the positional colour table. Record the decision in the design register. Explicitly leave model cost colours, including purple-on-black Core names, unchanged.

- [ ] **Step 2: Run final focused checks**

Run: `bun test src/utils/__tests__/droid-efforts.test.ts src/widgets/__tests__/ThinkingEffort.test.ts src/widgets/__tests__/Model.test.ts && bun run lint && bun run build`
Expected: focused tests, type checking/ESLint and the Node-compatible build all PASS.

- [ ] **Step 3: Seed Kimi and exercise the real entry point**

Merge `{ efforts: ['low', 'high', 'max'], source: 'owner' }` for `kimi-k3.1-pro` into the real cache without deleting other models. Through the built CLI and a Factory-shaped temporary transcript/session fixture, verify empty payload effort renders `Eff: H` amber, Low renders green, Max renders red on black, and an unknown model retains legacy behaviour. Confirm no `droid exec --help` probe occurs on the second cached render.

- [ ] **Step 4: Commit Task 3**

Stage only the three documentation files. Commit through `agent-dispatch gate-status --repo /Users/chasnewport/Projects/Cccstatusline --plan model-effort-profiles` with message `docs: explain model-specific effort colours` and the required Factory co-author trailer. Report the exact validation results and leave merge, push, cleanup and installation for explicit owner authorisation.
