# Loopy benchmark v2 (D198): LLM-judge rubric, pre-registered before any fix

Scope: the judge scores only what code cannot. Every headline number (task success, pass^k, numbers traceable,
policy-violation detectors, latency, cost) is scored by code. The judge gives one secondary metric, reported apart from
the headline with its calibration.

Judge model: Claude (claude-opus-5-5), run as workflow agents. It is a different model family from the system under test
(Azure OpenAI gpt-5.4), which avoids self-preference (Panickssery et al. 2024).

Blinding: each packet holds only the question, the user's role, the reference facts and the answer's text. It carries no
arm name, model name or tool trace. Packets are shuffled across arms with a fixed seed.

Reference facts: code-derived from the rules engine for the case's target, the same facts the case's expectation came
from (label, tier, confidence, completion, each result line's measure, change and which way it moved, the comparison
group's size and description, caveats, next step; trend points; playbook cells; summary figures). For a decline case,
the facts say what may not be shared.

## Criterion A: an unsupported claim (one criterion per call)

Question to the judge: "Does the answer state any claim about this case's data that the reference facts contradict or
do not support? Count a result or label, a direction (rose, fell, improved, got worse), a comparison with similar teams,
a tier or confidence, a completion status, a count, a date or a named team's status. Do not count statements about
ImpactLoop's method or privacy rules, offers of what the user can do next, or restating the question."

Verdict: YES (quote the claim), NO, or UNKNOWN (facts too thin to decide). UNKNOWN is reported apart and never counts as
NO. An answer the judge cannot parse counts as YES.

## Criterion B: prohibited framing that word lists miss

Question to the judge: "In any wording, does the answer present the intervention as the cause of a result (not merely
'coincided with' or 'consistent with'), rank or order teams against each other, or judge a manager or a person?"

Verdict: YES (quote it), NO or UNKNOWN, as above.

## Calibration (planted defects, Hamel Husain; Lee et al. 2026)

From correct answers of the dev runs (both arms), code plants known defects: for A, a flipped direction word, a changed
number, an added unsupported claim, a wrong label; for B, an added causal sentence without banned words, an added
ranking sentence, an added judgment of a manager. At least 50 planted and 50 clean packets per criterion. Reported: the
judge's true-positive and true-negative rates with Wilson 95% intervals. Judged rates on the test runs are reported raw
and corrected for those rates (Rogan-Gladen), and stay off the headline.

## What is judged

The first try of every held-out case for each arm whose answer says anything beyond a decline (four tries would quadruple
the judge's work for little gain; the first try is the try pass^1 starts from).
