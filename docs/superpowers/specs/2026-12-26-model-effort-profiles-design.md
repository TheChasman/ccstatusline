# Model-specific effort traffic lights

## Intent

Factory models do not share one effort scale. Kimi K3.1 Pro supports Low, High and Max, but the current fixed labels colour High amber and Max as a burner, and an empty Factory payload can fall through to Claude's unrelated Medium setting. The status line should learn a model's ordered effort levels once, persist them, resolve Factory's live effort, and colour each active level by its position in that model's scale.

## Goals

- On first use in a Factory session, interrogate Droid's local CLI metadata for the model's supported efforts and persist the ordered profile in `~/.config/ccstatusline/model-efforts.json`.
- Remember unsuccessful probes so rendering does not repeatedly spawn the CLI.
- Seed Kimi K3.1 Pro's hidden profile from the owner-supplied ordered levels `low`, `high`, `max`.
- When Factory's status payload omits the current effort, read `reasoningEffort` from the session's sibling `.settings.json` file, provided its model matches the payload.
- Preserve the existing palette for five- and six-level models and existing custom level-colour behaviour.
- Keep rendering best effort: a missing CLI, unreadable cache or failed write never prevents status-line output.

## Non-goals and anti-goals

- No network calls, model invocation, interactive Droid session or recurring probe on every render.
- No changes to the text abbreviations or the user's custom per-level colour editor.
- No committed hard-coded Kimi profile and no new settings migration.
- No reuse of Claude's `effortLevel` as a fallback for an identified Factory session.
- No automatic refresh of a successfully persisted profile; first-use discovery is the requested boundary.

## Approaches

1. **CLI-probed persistent profiles (chosen).** Parse `droid exec --help` once per uncached Factory model and save the result. This adapts without releases and matches the owner's first-use, interrogate-and-persist rule. Hidden models absent from the help catalogue need an owner-supplied profile, so Kimi is seeded during live setup.
2. **Committed static profiles.** Simpler lookup, but every new or hidden model needs source changes and a release. Rejected because it is not first-use discovery or persistence.

## Design

The cache is a small versioned JSON document keyed by model ID. Each entry holds either an ordered `efforts` array or a null value for a failed/unknown probe, plus its source. Cache reads and atomic writes are best effort and use the existing cache-lock pattern to avoid concurrent writers losing profiles.

Only an identified Factory transcript triggers a CLI probe. Claude Code rendering never shells out to Droid. A cached positive or negative entry is used without another probe. If no profile is available, the existing canonical label-to-colour mapping remains the fallback.

For a known profile, `off`, `none` and `auto` stay grey and are excluded from the active-level ramp. Active levels use provider order, not their names:

| Active levels | Colours in provider order |
| --- | --- |
| 1 | red |
| 2 | green, red |
| 3 | green, amber, red |
| 4 | green, purple, amber, red |
| 5 | green, purple, amber, red, bold red on white |
| 6 | pale blue, green, purple, amber, red, bold red on white |

Kimi therefore renders `L` green, `H` amber and `MAX` red. Existing five-level Low through Max and six-level Minimal through Max palettes are unchanged.

Effort resolution keeps live status JSON first. For a Factory payload whose model effort is empty, the sibling Factory session settings supply `reasoningEffort` before any transcript fallback. Claude settings remain a fallback only when the payload is not identified as Factory. Display text still comes from the resolved effort label.

## Builder latitude

Use the repository's existing synchronous file/cache utilities and test idioms. Keep the parser scoped to Droid's documented help layout and tolerate missing or malformed sections. Add focused tests for first-use positive and negative persistence, cache hits, Kimi's three colours, Factory session effort resolution and fallback, and legacy palettes. Live setup writes the owner-supplied Kimi profile to the real cache after the implementation has passed its checks.
