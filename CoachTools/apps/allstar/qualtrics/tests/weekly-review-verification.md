# Weekly Review verification

## Email formats

Choose **Classic** or **Weekly by rule** next to **Generate Email Files** or in **Review and generate**. Both use the same report and saved weeks. Changing the choice does not run the rules again or add a history entry.

**Classic** is the default and retains the original Coaching Opportunity Review metrics and layout. Overall Coaching Rate counts each identified representative once, with credit for a match on any rule. Individual rule rows still show the separate matches and gaps. The Representatives Identified card includes its five color bands. Priority and success lists contain up to three people each.

Linked KPIs compare the latest three measured weeks with the preceding three. Each KPI has its own average. The manager dashboard and workbook continue to show weekly needs, coverage by flag, and improvement after coaching.

Run `node ../../tests/browser-qualtrics-classic-email.test.js` to exercise the live ZIP on fictional CSVs. Set `QUALTRICS_SAMPLE_EML_PATH` to save the unsent coach message. The test checks 7 of 10 reps coached, the 10–14 band, three needs, three successes, and all six headers. It verifies the uncoached average, coached average and change for Cash Appointment Rate, Wiper Rate and Call Quality.

### Weekly by rule

Open a coach's review and select a rule name for the Build Rules description enabled for reports, its conditions and goal. Select a rep for up to ten weeks of results by rule. The same descriptions expand inside the dialog. Escape returns focus to the name. The exported coach message uses internal bookmarks and return links. The descriptions and individual histories are readable by scrolling if the mail client ignores bookmarks.

The first card counts unique reps. The three rings show first coaching on time, improvement after coaching, and meeting goal while clearing the full rule. Each figure is readable with images blocked. The timing denominator counts verifiable first deadlines reached on a second consecutive qualified flag. An earlier matching record in the configured lookback can prevent a new need. Missing results break a streak and never count as a recovery.

Each eligible rep and rule contributes at most one comparison. Compare the last measured week before the latest matching coaching to the current full week after it, using the main measure's direction. A standalone checklist incident cannot supply a coaching date for impact. An improvement can still leave another condition flagged. The executive edition separates first coaching, follow-up and average improvement by coach and rule.

Run `node ../../tests/browser-qualtrics-weekly-review.test.js` for both selectors, the saved description and rep dialog, bookmark targets, generation and reopening a week after clearing source files. Run `node --test ../../tests/qualtrics-by-rule.test.js ../../tests/qualtrics-rule-measures.test.js ../../tests/qualtrics-rule-leadership.test.js ../../tests/qualtrics-email-rings.test.js` for the calculations, team scope and embedded images.

## Manager dashboard and older saved weeks

The Saturday, December 12 fixture uses fictional representatives and coaches. The messages in `../samples/` are regression fixtures for saved assessments that predate the return to Coaching Opportunity Review.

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

## This week and saved history

The manager table counts distinct representatives and distinct representative/behavior pairs. Select a count to filter the queue. Two rules about the same behavior create one need. If one rule has a match and a second still needs coaching, the missing rule stays visible. Reps with only missing statistics and old commitments without a current measured miss stay out of this total. Overdue work appears separately and can overlap with this week's needs.

On the first run the coach shows **First report**. History uses that coach's last earlier week with measured results in scope. Saving and regenerating the same week cannot create a prior week. A transfer leaves the previous week's history with the original coach. Incoming documented sessions can provide recent coverage or paired results on the first run.

The fixture has eight people and ten current needs. Dana Ortiz has two people across four needs. Taylor Brooks has five people with five needs, including one unresolved rule for Kai Chen. Cameron Mills has one person with one need. Chris Ellis has earlier history and no pending work.

## Recent coaching and five-week completion

Set **Recent coaching (weeks)** in Weekly Report or in Data / Key Files. Both settings use the same value. The three-week default includes the date 21 days before the report through the full report day. For a December 12 report this means November 21 through December 12. The sample fixture uses a six-week interval.

Weekly Report checks each flagged rep against the saved rule. A matching session before the first flag counts toward recent coverage and can prevent a new coaching request. The report keeps existing deadlines separate. The same representative can meet two rules with one conversation if both sets of terms match.

- Description rules use the coaching notes. Type or description rules also check both coaching type columns. Any listed phrase can match.
- When the rule names a checklist incident, a matching incident also counts on its incident date. An incident alone never supplies the coaching date for an improvement calculation. A checklist-only rule ignores unrelated coaching.
- An explicit coaching or incident date takes priority over creation dates. If the event column exists but the date is unusable, check the source. Older files without that column can use their fallback date.
- Without a category, checklist phrase or enabled impact topic, any dated coaching for the same rep counts. A unique full name can connect a name-only source to an employee ID. The coach on the original record can differ from the current coach.

**Coaching match check** opens automatically for a report with flags and zero matches. Expand a rule to see dates, saved terms and match evidence. **Show in reports** displays the rule’s formatted instructions once in the coach email. These instructions explain the rule and do not change its matching criteria.

Select a rep to see prior concerns. Dated history counts distinct earlier reporting weeks. The same week in multiple files counts once. A name-only Concern History total appears separately because it may overlap those weeks.

| Measure | Taylor Brooks | Calculation |
|---|---|---|
| Reps coached | 60% (3/5) | At least one matching session per flagged rep. Count each rep once. |
| Recent coaching by flag | 33.3% (3/9) | One match per rep and rule. One additional flag is unresolved. |
| Completed over five weeks | 82.6% (19/23) | First coachings completed on time or late, divided by verifiable needs due. |
| On time over five weeks | 70% (16/23) | First coaching completed by its deadline. |
| Average improvement | +10.7 pp (14 comparisons) | Average signed change across comparable observations. |

Recent coverage and improvement use current team assignments. Five-week completion and timeliness use ownership when due. Coaching before a flag counts as recent within the selected dates. It cannot meet the deadline for a new need. Exclude uncertain flags from coverage and show a dash for no denominator. A positive match establishes rep coverage even if another flag is unresolved. A rep with no known matches and at least one unresolved flag stays outside the rep denominator.

The executive email summarizes up to four behaviors with the most uncovered flags. With no current flags it falls back to first coachings due. The **Recent coaching** and **Rule detail** sheets provide the full breakdown. Regenerating from the original files applies the new matching logic. Opening a saved revision preserves its recorded assessment.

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
node ../../tests/browser-qualtrics-weekly-review.test.js
node ../../tests/browser-qualtrics-message-editors.test.js
node weekly-review-benchmark.cjs
```

The acceptance suite compares the checked-in EML samples to a fresh export at a fixed timestamp. Set `WRITE_WEEKLY_EMAIL_SAMPLES=1` when intentionally regenerating them.
