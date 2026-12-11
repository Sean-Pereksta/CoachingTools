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

The export test decodes both MIME parts and compares them to the selected audience’s wording. A busy coach’s email shows three of four urgent reps. The test reopens the generated ZIP and reads the XLSX with the repository’s bundled libraries to verify all four urgent names are present. The quiet coach’s email includes completed work and the next check. Both email layouts fit Chromium viewports of 375, 768 and 1,280 pixels without horizontal overflow. Desktop Outlook and mobile mail clients were not tested directly.

The rule-by-rule appendix includes people outside the three-person focus. Two Wiper Offer rules pull Kai Chen. His documented session includes “replacement wipers,” which verifies one rule. The other requires “blade replacement” or “new blades” and shows no matching coaching. Nell Diaz’s ambiguous second topic stays unverified. Morgan Reed’s November 7 coaching appears as earlier practice within the 42-day lookback and his November 21 commitment stays open. Tests check every pulled representative in each audience, the offline **Rule detail** and **Rule coverage** sheets, zero pulls versus insufficient evidence and the exact wording reopened after backup and restore.

The 17 existing Qualtrics Node regression scripts and the new adapter test passed, as did five existing browser scripts and the new end-to-end browser test. The standalone and embedded checks exercised saved-rule evaluation, email export, PDF export and archival through the application. Both exported PDFs passed the PDF header check. The mounted workspace also retained an edited coach focus through EML export, kept the sent event separate, and reopened an identical week without a second revision.

## Browser timing

Chromium 158.0.8127.108 on Windows, 1366 × 768 viewport. The benchmark saved 50 weekly snapshots for 200 representatives and five behaviors (50,000 observations with saved-rule evidence) in a fresh native IndexedDB database. It verified the five rule groups and expanded one to read its representative rows. It then opened 30 fresh workspace instances on the same saved week, filtered for a different representative each time and opened their history. Timings run through the rendered result and an animation frame.

| Operation | Measured p95 | Target p95 |
|---|---:|---:|
| Open a saved week with its summary cached | 53.8 ms | 500 ms |
| Open a representative’s history | 52.5 ms | 300 ms |
| Filter the queue | 13.5 ms | 150 ms |

The first uncached, 50,000-observation reconstruction took 2,369.1 ms. The timings cover an archived week on this machine. Importing new workbooks and network delivery of mail fall outside these measurements.

## Reproduce

Run from this directory using Node 24. `fake-indexeddb` is a test dependency for the archive suite. Playwright with Chromium is required for the browser benchmark. Set `CHROMIUM_PATH` to use an installed browser executable.

```sh
node --test weekly-review-acceptance.cjs weekly-review-archive.cjs
node weekly-review-benchmark.cjs
```

The acceptance suite compares the checked-in EML samples to a fresh export at a fixed timestamp. Set `WRITE_WEEKLY_EMAIL_SAMPLES=1` when intentionally regenerating them.
