# Weekly Review verification

The Saturday, December 12 fixture uses fictional representatives and coaches. Each email in `../samples/` comes from the same renderer and MIME encoder used by Weekly Review.

| Coach | On time / due | Late | Open in five weeks | Overdue reps | Overdue needs | Oldest |
|---|---:|---:|---:|---:|---:|---:|
| Dana Ortiz | 10/16 | 3 | 3 | 2 | 4 | 36 days |
| Taylor Brooks | 16/23 | 3 | 4 | 4 | 4 | 21 days |
| Cameron Mills | 12/15 | 2 | 1 | 1 | 1 | 10 days |
| Chris Ellis | 11/12 | 1 | 0 | 0 | 0 | — |

The organization recorded 49 of 66 first coachings on time (74%). Eight five-week open needs and Dana’s older need account for nine overdue needs across seven people. Tests sum weekly, category and behavior counts independently. They also exercise two rules for one behavior, same-behavior repeats, distinct unresolved behaviors, a valid zero out of twelve, missing evidence, topic verification and historical cutoffs.

Archive checks cover saving an unchanged week twice, retaining and opening prior revisions, previewing merge conflicts, both conflict choices, overlapping organization and coach evidence, full restore and four independently dated event types. A transferred commitment retains its first due date and historical coach. An incomplete week retains the scheduled follow-up.

The coach email highlights up to three people and groups all eligible names by rule. A test with 20 qualifying people, a stale saved selection and one missing sample checks that all 20 names appear and that the coaching phrases appear only once. The quiet week skips empty sections. The executive email shows each coach's standing and average improvement, plus coverage for up to four behaviors ranked by open needs. The workbook retains every behavior, all rule criteria and the full queue.

Two Wiper Offer rules pull Kai Chen. His documented session includes "replacement wipers," which verifies one rule. The other requires "blade replacement" or "new blades" and shows no matching coaching. Nell Diaz's ambiguous second topic stays unverified. Morgan Reed's November 7 coaching counts as recent within the 42-day lookback. His November 21 commitment still needs a subsequent matching coaching.

## Average improvement after coaching

Count one comparison for the latest verified coaching per currently measured rep and behavior. Use the linked statistic when configured. Otherwise, compare archived weekly results for the same rule, version, unit and direction. Average up to three measured weeks on either side within 84 days of the coaching, through the report cutoff. Skip the coaching week. Each side must have at least one valid measurement.

Average the individual changes with equal weight. A rate moving from 50% to 70% contributes +20 percentage points (pp). Reverse the sign for lower-is-better measures, keep declines and unchanged results, and report non-rate measures separately by metric. Missing pairs contribute nothing to the comparison count. The **Coaching improvement** sheet provides the before and after averages, measurement counts and dates for verification.

The fixture produces +10.7 pp across 14 comparisons for Taylor Brooks, +12.5 pp across 9 for Chris Ellis and +11.9 pp across 45 overall. The export tests decode the plain text and formatted email, reopen the ZIP and check its workbook. Chrome tests cover standalone, embedded and portable workflows, including a +20 pp example after archive restore. These checks used synthetic data. Desktop Outlook and mobile mail clients were not tested directly.

## Browser timing

Chromium 158.0.8127.108 on Windows, 1366 × 768 viewport. The benchmark saved 50 weekly snapshots for 200 representatives and five behaviors (50,000 observations with saved-rule evidence) in a fresh native IndexedDB database. It verified the five rule groups and expanded one to read its representative rows. It then opened 30 fresh workspace instances on the same saved week, filtered for a different representative each time and opened their history. Timings run through the rendered result and an animation frame.

| Operation | Measured p95 | Target p95 |
|---|---:|---:|
| Open a saved week with its summary cached | 33.2 ms | 500 ms |
| Open a representative’s history | 50.0 ms | 300 ms |
| Filter the queue | 16.8 ms | 150 ms |

The first uncached, 50,000-observation reconstruction took 2,537.6 ms. The timings cover an archived week on this machine. Importing new workbooks and network delivery of mail fall outside these measurements.

## Reproduce

Run from this directory using Node 24. `fake-indexeddb` is a test dependency for the archive suite. Playwright with Chromium is required for the browser benchmark. Set `CHROMIUM_PATH` to use an installed browser executable.

```sh
node --test weekly-coaching-impact.cjs weekly-review-acceptance.cjs weekly-review-archive.cjs
node weekly-review-benchmark.cjs
```

The acceptance suite compares the checked-in EML samples to a fresh export at a fixed timestamp. Set `WRITE_WEEKLY_EMAIL_SAMPLES=1` when intentionally regenerating them.
