# WP-42 OCR experiments

All runs use the same 38 cached original JP2 filename indices 401–438 in
`catalogofcopy19683222libr`. Penn is read **after** parsing, only for a benchmark;
no Penn values repair OCR or supply a title. Its 1968 first-renewal-year list
contains 63 distinct periodical titles. Title comparison strips punctuation and
an initial article; the candidate figure includes entries awaiting review.
Queue totals include unresolved blocks as well as candidates, so they need not
sum to the candidate count. These are OCR-only figures, before WP-43 agreement.

| Experiment                                                  | Candidates | OCR accepted |        Queued | Candidate titles / 63 | Accepted titles / 63 |
| ----------------------------------------------------------- | ---------: | -----------: | ------------: | --------------------: | -------------------: |
| Main baseline (WP-39)                                       |      3,733 |          192 |         3,595 |                    50 |                    7 |
| Exclude role/layout tokens from confidence                  |      3,733 |          191 |         3,596 |                    50 |                    7 |
| Date formats and inline volumes                             |      3,733 |          203 |         3,584 |                    50 |                    8 |
| 2× grayscale, deskew, Otsu, whole-column OCR                |      3,736 |          138 |         3,659 |                    49 |                    4 |
| Above plus scoped volume confidence                         |      3,736 |          156 |         3,641 |                    49 |                    4 |
| Native OCR plus scoped volume/date changes                  |      3,733 |          221 |         3,566 |                    50 |                    8 |
| Combined legacy/LSTM whole-column engine                    |      3,242 |           42 |         3,340 |                    42 |                    3 |
| Spatial word fusion, native first pass                      |      3,742 |          344 |         3,452 |                    51 |                    7 |
| Line grammar, constrained-only numeric pilot (v8)           |      3,279 |            9 | Not collected |         Not collected |                    0 |
| Line grammar, audited first-pass/constrained selection (v9) |      3,245 |          219 |         5,313 |                    48 |                   10 |
| After issue-designation guards (v10, final)                 |      3,245 |          171 |         5,380 |                    48 |                    5 |

The first seven experiments were rejected; their free-text parser changes are
not part of this PR. The v8 pilot showed that small constrained crops can add a
spurious leading digit. V9 retains both readings and selects the higher-confidence
format-valid read, with an unchanged minimum score of 80. This is not independent
evidence, so it cannot substitute for WP-43 agreement.

The v9 review counts were: `low-confidence` 2,757; `grammar` 2,171; `run-break`
246; `margin-noise` 139. Accepted-title recall was **10/63 (15.87%)**, below the
then-current 60% target (withdrawn by the lead on 2026-11-07). Agreement accepted zero: every one of the 3,245 candidates was
`single-source`, because no corresponding vision transcriptions were checked in.

## Spot check and next change

`audit-1968-v9.json` records 30 visually checked OCR-accepted entries, selected
across 30 distinct titles in source order, with source hashes and exact line
references. Sixteen had a known error, mostly an omitted printed issue date.
One further claimant spelling needs closer inspection. This is an error-finding
sample, not a population precision estimate. No sampled registration number or
mandatory registration date was observed to differ from its image.

The generic fixes prompted by that check are: preserve a day in printed issue
dates; queue unparsed printed designations (including seasons and inline
volume/issue text); distinguish an actual standalone `No.` from a clipped volume
prefix using its word position. None of the sampled readings were hand-repaired.
V10 reran all 38 pages. `validation-1968.json` records the final summary and
page hashes. OCR-only acceptance is **171**, with **5,380** review items:
`low-confidence` 2,746; `grammar` 2,248; `run-break` 247; `margin-noise` 139.
Candidate-title recall is **48/63 (76.19%)**; accepted-title recall is
**5/63 (7.94%)**. Agreement again accepted zero, with 3,245 `single-source`
review items. No corresponding WP-43 files existed in this checkout.

A fresh 30-entry sample is in `audit-1968-v10.json`. Five entries had known
errors: Cavalry Journal's Jan-Feb date was truncated and its title gained a
quote; G-8's title prefix was lost; the Journal of Accountancy claimant had a
spurious word split; Popular Western's title gained a comma; Voice of the I AM
lost title/claimant text. Every observation has the original image URL, hash,
retrieval date and exact line references. No sampled registration number or
mandatory registration date was observed to differ from its image. The sample
is not a population precision estimate. The sample observations are an audit,
not input to any import or repair step.

## Amended acceptance rule (2026-11-07)

The lead withdrew the OCR-only 60% target after reviewing these audits. The
figures above remain historical, informational measurements. Overall success
is measured after agreement against the WP-43 1968 transcriptions, under #78.

Agreement now requires exact registration numbers, dates and issue designation.
Titles may match after case/punctuation/quotes/article/whitespace normalisation,
or as an OCR prefix/suffix of the vision title, or within edit distance 2 when
both normalised titles have at least 8 characters. Claimants need not match;
any uncertain vision field still blocks acceptance. Stored text comes from
vision, with both complete readings, original OCR review reasons and the
`ocr+vision-agree` method in provenance. These are agreement changes, not repairs
from Penn or from the audit. The original OCR metrics, threshold and audit
observations above are unchanged. The old all-fields-exact/strict OCR-reason
veto no longer defines acceptance. Missing vision still blocks import.

## Reproduction

See `pipeline/README.md` for installation and the offline annual command. This
run used Node 24.22.1, Tesseract 5.5.0, ImageMagick 7.1.1-43. The system LSTM
English model SHA-256 was
`7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2`;
the legacy numeric model is checksummed in `model.ts`. Cache names encode the
grammar version. Raw scans, full-page crops and traineddata stay outside Git.
