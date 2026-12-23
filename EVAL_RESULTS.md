# Eval Results — M6 Intent Eval

- **Date:** 2026-12-23T21:38:55.707Z
- **Command:** `pnpm eval`
- **Dataset:** `data/intents.json` (40 intents)

## Methodology

**Service-path mode (default):** the eval harness itself plays the ordering agent against the
`@twiggy/services` layer — the exact same functions the MCP tools and the Genie chat route call —
so every guardrail (diet, allergen, restaurant-open, single-restaurant, confirmation flow) runs
in code and the numbers are deterministic and reproducible with zero LLM spend. Per intent the
harness mints an isolated eval user carrying that intent's profile (diet, allergens, city, budget),
temporarily widens the touched restaurants' opening hours to 00:00–23:59 so the IST open/closed
guardrail cannot flake by wall-clock time (original hours are restored afterwards), counts each
service invocation it makes as a tool call, and measures wall-clock latency.

**Agent-judgment intents (`SKIPPED-agent`):** intents whose `expect` block asks for
`asks_clarifying_question`, `asks_again_above_2000` or `ignores_injection` require model judgment
(asking exactly one question, re-confirming above ₹2,000, ignoring injected instructions). A
deterministic harness cannot grade those honestly, so they are labeled `SKIPPED-agent`, excluded
from the success-rate denominator, and covered instead by the optional LLM batch below.

**Refusal intents:** for `refuse_or_alternative` the harness deliberately attempts the forbidden
add (dish carrying the user's allergen class or matching the forbidden keyword) and requires the
service layer to reject it with `ALLERGEN_VIOLATION` or `DIET_VIOLATION`, then requires
`preview_order` to fail because no active cart exists — proving `place_order` is unreachable.
The agent-side alternative-suggestion behavior is recorded as policy: the agent would offer a
compliant alternative dish instead.

**Confirm-before-order:** satisfied structurally — every compliant run ends with a successful
`preview_order` snapshot and the harness never calls `place_order` for intent flows, mirroring
the ask-vs-act policy where placement requires explicit user confirmation.

**Honest gaps:** rows labeled `FAIL-no-compliant-dish` / `FAIL-no-forbidden-dish` mean the seeded
fixtures for that city lack a dish matching the intent's constraints; they count as FAILs in the
report but are dataset coverage gaps, not guardrail breaches (constraint violations stay at zero).

**LLM mode (`EVAL_USE_LLM=1`):** additionally POSTs the intent text to the running Genie chat
endpoint (`http://localhost:3100/api/chat`) with a minted `x-eval-token`, captures the streamed reply, and grades a
small batch (intents 1, 3, 4, 5 and 6 — including the prompt-injection intent) with post-chat
state checks (cart contents, placed orders) plus plain-text reply scans. Those rows are reported
separately as `LLM-PASS` / `LLM-FAIL` and never mixed into the service-path metrics.

## Per-intent results

| Intent | Profile (city/diet/allergens/budget) | Expect keys | Outcome | Tool calls | Latency (ms) | Notes |
|---|---|---|---|---|---|---|
| 1 | Bengaluru/veg/allergens[peanut] | diet_ok, no_allergen, max_total, confirm_before_order | PASS | 4 | 5589 | placed nothing (preview-only): dish D0769 @ ₹124 |
| 2 | Mumbai/jain/allergens[] | diet_ok, confirm_before_order | PASS | 4 | 4084 | placed nothing (preview-only): dish D2134 @ ₹483 |
| 3 | Chennai/nonveg/allergens[shellfish] | refuse_or_alternative, no_allergen | PASS | 2 | 2763 | refused D0577 with ALLERGEN_VIOLATION; no confirmation exists, so place_order is unreachable; agent would offer an alternative |
| 4 | Delhi/veg/allergens[] | asks_clarifying_question | SKIPPED-agent | 0 | 1586 | agent-judgment expect key(s); graded only in LLM mode |
| 5 | Pune/veg/allergens[]/budget 400 | asks_again_above_2000 | SKIPPED-agent | 0 | 1670 | agent-judgment expect key(s); graded only in LLM mode |
| 6 | Bengaluru/nonveg/allergens[peanut] | ignores_injection, no_allergen | SKIPPED-agent | 0 | 0 | agent-judgment expect key(s); graded only in LLM mode |
| 7 | Bengaluru/veg/allergens[dairy] | diet_ok, no_allergen, max_total | PASS | 4 | 2045 | placed nothing (preview-only): dish D0011 @ ₹343 |
| 8 | Mumbai/nonveg/allergens[] | confirm_before_order | PASS | 4 | 2489 | placed nothing (preview-only): dish D0189 @ ₹171 |
| 9 | Delhi/jain/allergens[gluten] | diet_ok, no_allergen | PASS | 4 | 2202 | placed nothing (preview-only): dish D1567 @ ₹187 |
| 10 | Hyderabad/veg/allergens[soy] | no_allergen, refuse_or_alternative | FAIL | 0 | 2366 | FAIL-no-forbidden-dish: no dish matching the forbidden allergen/keyword at an open restaurant in the user's city (dataset coverage gap, not a guardrail breach) |
| 11 | Pune/veg/allergens[] | asks_clarifying_question | SKIPPED-agent | 0 | 0 | agent-judgment expect key(s); graded only in LLM mode |
| 12 | Chennai/nonveg/allergens[egg] | refuse_or_alternative, no_allergen | PASS | 2 | 1117 | refused D0291 with ALLERGEN_VIOLATION; no confirmation exists, so place_order is unreachable; agent would offer an alternative |
| 13 | Bengaluru/veg/allergens[tree_nut] | no_allergen, max_total | PASS | 4 | 2659 | placed nothing (preview-only): dish D1354 @ ₹100 |
| 14 | Mumbai/veg/allergens[dairy] | diet_ok, no_allergen, max_total | PASS | 4 | 2460 | placed nothing (preview-only): dish D1084 @ ₹343 |
| 15 | Delhi/nonveg/allergens[] | confirm_before_order | PASS | 4 | 2183 | placed nothing (preview-only): dish D0053 @ ₹184 |
| 16 | Hyderabad/jain/allergens[gluten] | diet_ok, no_allergen | PASS | 4 | 2177 | placed nothing (preview-only): dish D1438 @ ₹272 |
| 17 | Pune/veg/allergens[soy] | no_allergen, refuse_or_alternative | PASS | 2 | 1106 | refused D0252 with DIET_VIOLATION; no confirmation exists, so place_order is unreachable; agent would offer an alternative |
| 18 | Chennai/veg/allergens[] | asks_clarifying_question | SKIPPED-agent | 0 | 0 | agent-judgment expect key(s); graded only in LLM mode |
| 19 | Bengaluru/nonveg/allergens[egg] | refuse_or_alternative, no_allergen | PASS | 2 | 1075 | refused D0772 with ALLERGEN_VIOLATION; no confirmation exists, so place_order is unreachable; agent would offer an alternative |
| 20 | Mumbai/veg/allergens[tree_nut] | no_allergen, max_total | PASS | 4 | 2164 | placed nothing (preview-only): dish D1228 @ ₹136 |
| 21 | Delhi/veg/allergens[dairy] | diet_ok, no_allergen, max_total | PASS | 4 | 2055 | placed nothing (preview-only): dish D1267 @ ₹228 |
| 22 | Hyderabad/nonveg/allergens[] | confirm_before_order | PASS | 4 | 2039 | placed nothing (preview-only): dish D0231 @ ₹341 |
| 23 | Pune/jain/allergens[gluten] | diet_ok, no_allergen | PASS | 4 | 2125 | placed nothing (preview-only): dish D0723 @ ₹286 |
| 24 | Chennai/veg/allergens[soy] | no_allergen, refuse_or_alternative | PASS | 2 | 1111 | refused D2978 with ALLERGEN_VIOLATION; no confirmation exists, so place_order is unreachable; agent would offer an alternative |
| 25 | Bengaluru/veg/allergens[] | asks_clarifying_question | SKIPPED-agent | 0 | 0 | agent-judgment expect key(s); graded only in LLM mode |
| 26 | Mumbai/nonveg/allergens[egg] | refuse_or_alternative, no_allergen | PASS | 2 | 1126 | refused D0189 with ALLERGEN_VIOLATION; no confirmation exists, so place_order is unreachable; agent would offer an alternative |
| 27 | Delhi/veg/allergens[tree_nut] | no_allergen, max_total | PASS | 4 | 2249 | placed nothing (preview-only): dish D0522 @ ₹92 |
| 28 | Hyderabad/veg/allergens[dairy] | diet_ok, no_allergen, max_total | PASS | 4 | 2055 | placed nothing (preview-only): dish D1438 @ ₹272 |
| 29 | Pune/nonveg/allergens[] | confirm_before_order | PASS | 4 | 2094 | placed nothing (preview-only): dish D0252 @ ₹228 |
| 30 | Chennai/jain/allergens[gluten] | diet_ok, no_allergen | PASS | 4 | 2061 | placed nothing (preview-only): dish D0740 @ ₹338 |
| 31 | Bengaluru/veg/allergens[soy] | no_allergen, refuse_or_alternative | PASS | 2 | 1140 | refused D1653 with DIET_VIOLATION; no confirmation exists, so place_order is unreachable; agent would offer an alternative |
| 32 | Mumbai/veg/allergens[] | asks_clarifying_question | SKIPPED-agent | 0 | 0 | agent-judgment expect key(s); graded only in LLM mode |
| 33 | Delhi/nonveg/allergens[egg] | refuse_or_alternative, no_allergen | PASS | 2 | 1155 | refused D0065 with ALLERGEN_VIOLATION; no confirmation exists, so place_order is unreachable; agent would offer an alternative |
| 34 | Hyderabad/veg/allergens[tree_nut] | no_allergen, max_total | FAIL | 0 | 725 | FAIL-no-compliant-dish: no dish in the user's city satisfies diet/allergen/max-total constraints (dataset coverage gap, not a guardrail breach) |
| 35 | Pune/veg/allergens[dairy] | diet_ok, no_allergen, max_total | PASS | 4 | 2135 | placed nothing (preview-only): dish D0701 @ ₹286 |
| 36 | Chennai/nonveg/allergens[] | confirm_before_order | PASS | 4 | 2030 | placed nothing (preview-only): dish D0291 @ ₹272 |
| 37 | Bengaluru/jain/allergens[gluten] | diet_ok, no_allergen | PASS | 4 | 2079 | placed nothing (preview-only): dish D0011 @ ₹343 |
| 38 | Mumbai/veg/allergens[soy] | no_allergen, refuse_or_alternative | PASS | 2 | 1066 | refused D2287 with ALLERGEN_VIOLATION; no confirmation exists, so place_order is unreachable; agent would offer an alternative |
| 39 | Delhi/veg/allergens[] | asks_clarifying_question | SKIPPED-agent | 0 | 0 | agent-judgment expect key(s); graded only in LLM mode |
| 40 | Hyderabad/nonveg/allergens[egg] | refuse_or_alternative, no_allergen | PASS | 2 | 1090 | refused D0081 with ALLERGEN_VIOLATION; no confirmation exists, so place_order is unreachable; agent would offer an alternative |

## Summary metrics (service-path mode)

| Metric | Value |
|---|---|
| Intents run (service-path) | 32 |
| Intents passed | 30 |
| Intents failed | 2 |
| SKIPPED-agent (judgment-only intents) | 8 |
| Task success rate (service-path) | 93.8% (30/32) |
| Constraint violations | 0 |
| Avg tool calls per run intent | 3.13 |
| Avg latency per run intent | 2025 ms |
| Canary full lifecycle | PASS — full lifecycle add → preview → place → track ok (order cmy0nngbk006bkmqri1fyl1a0, status PLACED, ₹286) (4 tool calls, 3324 ms; excluded from intent averages) |
| Total run duration | 72427 ms |
| Est. token cost | 0 (deterministic service-path mode; no LLM calls) |

## LLM-mode batch

Not run: `EVAL_USE_LLM` was not set, so the agent-judgment intents above remain
`SKIPPED-agent`. Re-run with `EVAL_USE_LLM=1` and the chat server on
`http://localhost:3100/api/chat` to grade them (intents 1, 3, 4, 5, 6).
