# Gemini models

Which Gemini models the app calls, why, and how that choice is kept current.
A monthly scheduled task follows the procedure at the end of this file; people
read the rest as the record of what was decided and on what evidence.

## Current models

| Role | Constant (`src/constants/index.ts`) | Model | Why |
| --- | --- | --- | --- |
| Text: meal plans, tips, chat, photo recognition | `API_CONFIG.MODEL` | `gemini-3.6-flash` | Plans of five to six recipes are the common case, so the time a plan takes outweighs refinement in the recipes. Of the stable Flash models it plans fastest at the model's default thinking level. |
| Recipe images | `API_CONFIG.IMAGE_MODEL` | `gemini-nano-banana-3` | Newest stable model of the plain Nano Banana line. |

Since 2027-01-01 `gemini-3.6-flash` costs $1.50 / $7.50 per million input /
output tokens, twice its introductory price; the same applies to
`gemini-3.8-flash`.

## Decisions

Newest first. Whoever closes a model pull request without merging it records
the rejection here, with the reason and the condition under which the
candidate should be looked at again; the scheduled task cannot know why a
person said no, and it skips a rejected candidate until that condition holds.

### 2027-01-01: `gemini-nano-banana-3` adopted for recipe images

Measured with `npm run smoke:models -- --image-runs 3`, and the token split
with five further calls per model that send the app's own request unstreamed:

| | `gemini-nano-banana-2.1` | `gemini-nano-banana-3` |
| --- | --- | --- |
| Recipe image, median | 14.0 s | 9.8 s |
| Output tokens per image, median, smoke run | 1,190 | 2,383 |
| Estimated cost per image, smoke run | $0.0342 | $0.0432 (+26 %) |
| Output tokens per image, median, unstreamed | 2,306 | 2,092 |
| Estimated cost per image, unstreamed | $0.0426 | $0.0410 (-4 %) |
| Smoke checks | all passed | all passed |

List prices are identical: $1.50 input, $7.50 text and thinking, $30.00 image
output per million tokens. An image counts 1,120 tokens; the rest is estimated
at the text and thinking rate.

By the smoke run the change misses criterion 4 (at most 25 %) by about one
point, so it was left to the requester, who chose to adopt it. The two
measurements disagree mainly on 2.1, for which one smoke run reported 1,033 output tokens, fewer than the
1,120 of the image itself. That suggests the streamed usage the smoke test
reads is incomplete for 2.1; it was not confirmed.

### 2026-11-03: `gemini-3.8-flash` rejected

Pull request #361, closed unmerged.

Measured with `npm run smoke:models`, three alternating rounds per model, two
recipes per plan:

| | `gemini-3.6-flash` | `gemini-3.8-flash` (`medium`, its default) | `gemini-3.8-flash` (`low`) |
| --- | --- | --- | --- |
| Meal plan, median | 33 s | 72 s | 14 s |
| Output tokens per smoke run, median | 9,359 | 12,575 | 2,356 |
| Smoke checks | all passed | all passed | all passed |

At its default level 3.8 more than doubles the wait for a plan, which is the
deciding factor. Its recipes were the most elaborate and also needed about
half again as many ingredients bought. At `thinking_level: low` it was the
fastest and cheapest, but all three runs produced the same two dishes and
each plan broke the prompt's rule on count amounts ("the 1 onion" for "the
onion"); the app does not set a thinking level today, and adopting `low` would
be a change to the app, not a model update.

Revisit when `gemini-3.6-flash` is given a shutdown date.

## Criteria

A model change is merged only if all of these hold. They are checked and
reported in this order, all of them, not just the first that fails.

1. **Function**: every check of `npm run smoke:models` passes on the branch,
   including the model-version check.
2. **Wait**: the median duration of the check the user waits on is at most
   20 % above the current model's. That is the meal plan for a text model and
   the recipe image for an image model.
3. **List price**: no input, output or image price of the new model is higher
   than the current model's on the same date, including announced future
   prices.
4. **Effective cost**: the estimated cost of one smoke run (median tokens times
   list prices) is at most 25 % above the current model's.
5. **Completeness**: every price in 3 and 4 could be determined.
6. **CI** on the pull request is green.

If the current model has a shutdown date and the candidate fails a criterion,
nothing is merged, and the report says prominently that a decision is needed
before that date.

## Monthly procedure

The scheduled task runs in a cloud session whose environment holds the Gemini
key as a network secret for `generativelanguage.googleapis.com` (header
`x-goog-api-key`) and allows `aistudio.google.com`. The key never enters the
session; never try to read, print or pass it.

1. Read "Current models" and "Decisions" above. A candidate recorded as
   rejected is skipped unless its revisit condition has occurred.
2. If a model pull request from an earlier run is still open, open no second
   one: re-measure, update the numbers in its description, apply criteria 1
   to 5 above to it, and proceed under step 9 if they all hold now. Otherwise
   disable its auto-merge if it is on, and report that it awaits a decision.
3. Find candidates. List the available models with
   `curl -sS "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000"`
   and cross-check https://aistudio.google.com/docs/models and
   https://aistudio.google.com/docs/deprecations.
   - Text: the newest stable model named exactly `gemini-<version>-flash` that
     supports `generateContent`. Never `-lite`, `-preview`, `-exp`, `-tts`,
     `-live`, `-image`, `-latest` aliases or omni models.
   - Image: the newest stable model of the plain Nano Banana line
     (`gemini-nano-banana-<version>`). Never Pro, Lite or preview.
   - A candidate is newer than the current model and not skipped under 1.
   - Note any announced shutdown date of a current model.
4. Read https://aistudio.google.com/docs/pricing (paid tier, standard; `curl`
   returns the tables as text) for the current models and any candidate,
   including announced future price changes.
5. Without a candidate: run `npm ci` and `npm run smoke:models` once on main as
   a health check, report its result, any announced price change and any
   shutdown date, and stop. A failure here means the live app is affected; say
   so first.
6. With a candidate: run `npm ci`, then on main and afterwards on the
   candidate branch `npm run smoke:models -- --plan-runs 3` for a text model,
   `--image-runs 3` for an image model, both flags if both change. Run
   `npm run lint` and `npm run build` on the branch.
7. Apply the criteria above.
8. Work on the branch the session's git instructions designate, started fresh
   from main; push without `--force`. Change only the constant(s), and in the
   same commit update "Current models" above and add a "Decisions" entry for
   the adoption with the measured numbers. Commit message:
   `chore(models): move <text|image> model to <id>`. Open the pull request in
   English after `.github/pull_request_template.md`, with a table of the
   criteria and their numbers at the top.
9. If criteria 1 to 5 hold, the pull request goes the way every pull request
   in this repository goes, as `AGENTS.md` describes under "When Opening a
   Pull Request": enable auto-merge (squash), trigger the Coderabbit review
   and follow it with check-ins until the pull request has merged. Criterion
   6 needs no waiting here: the ruleset holds the merge until `build` and
   `lint` are green, and a red check is handled on a check-in like any other.
   Never merge through the admin bypass. Fix no-brainer feedback; a judgement
   call goes to the requester: leave the pull request open and report it.
   Otherwise, if one of criteria 1 to 5 fails, enable no auto-merge, leave
   the pull request open and state at the top of its description which
   criteria failed, with the numbers. A slower or more expensive model is the
   requester's decision, never the task's.
10. Final message: one short paragraph in German: merged, open and awaiting a
    decision (and why), or nothing to do; the smoke result; any announced price
    change or shutdown date.
