# Coaching Gaps workspace

Open Coaching Gaps from MyOne. The four tiles share the current authorized data snapshot. Use Back to return from a person or session. Main menu starts a new navigation path. The desktop no longer lists KPI Impact separately. Existing KPI links and saved windows have compatibility routes.

## Where existing work lives

| Previous entry point | Current location |
| --- | --- |
| Individual coach timeline, rep search, Quick Focus, secondary KPI, saved goals, date and volume gates | Timelines |
| Report card, gap list, streaks, recent alerts, reviewed and unreviewed QA, checklist criteria, corrective evidence and disclaimer rules | Timelines and the original report in Rep Details |
| Coaching lookup, source selectors, reload, settings and help | Timelines controls |
| Coach scores, historical coverage and scoring details | Coach Dashboard → Coach rankings |
| Team analysis, behaviors, sessions, checklist analysis and saved selections | Analysis → Analysis |
| List tester, pasted names, file inputs, Time Range Push, individual results and spreadsheet exports | Analysis → List Analysis |
| Weekly changes, positive and negative drivers, average change by coaching type and Team Summary | Coach Dashboard > Team health |
| Coaching effectiveness | Coach Dashboard > Roster > Coaching effectiveness button beside a name |
| Follow-up by week and coach comparison | Coach Dashboard > Opportunities |
| Table/Cards, custom pairs, attendance filter, exclusions, alternate totals, coaching notes, goal editor and PDF | Coach Dashboard > Impact & scenarios |
| Heatmap, team breakdown, coaching support, calculator and detailed investigations | Tabs inside Coach Dashboard > Impact & scenarios |
| Shared imports and source management | Existing MyOne Data Manager and import routes |
| Individual conversation, presentation and print | Employee View |

Cash uses blue, Wipers teal and Call Quality violet. A checkmark identifies the selected metric. Team Health opens on the last 60 calendar days through the reporting date and compares them with the preceding 60. Choose a completed week at the top for a week-over-week comparison. Reps need volume in both periods to count toward the improving percentage. The trend pools weekly volume, labels the percentage scale and shows the goal. Select a date for its volume and matching coaching. Expand a week to see changes in performance and volume mix. The coaching grid shows observed changes and sample sizes. Select a cell to inspect its evidence.

In Team Health, select **High concern**, **Medium concern**, **High or medium 1:1 need** or **Checklist follow-up** in Team Summary. The popup lists the people counted under the current filters, in priority order. Select a name for Rep Details. One person can qualify for several groups.

Before-and-after results use the later rate minus the earlier rate. A decline is negative. A measured zero counts, while a missing baseline or missing follow-up cannot contribute a gain, loss or paired average.

Opening a representative or their effectiveness chart from Roster selects the KPI’s Quick Focus coaching type. Cash, Insurance and Commercial share Appt Rate coaching. Each uses its own appointments and opportunities. Wipers and Call Quality use their respective topics. Roster buttons summarize Quick Focus coaching weeks in the selected range for the selected KPI. Green means a higher weighted average afterwards, red means lower, and neutral means flat at displayed precision or no usable comparison. The signed change is in percentage points. Count each coached person-week once. Compare measured rates within three weeks on either side, skipping the coaching week and pending or unmeasurable pairs. Weight both sides by the smaller volume. The count shows how much evidence is available. A single comparison can color a button and does not establish a pattern or cause.

In Timelines, the chart follows each visible KPI and uses its own vertical range. The dashed line marks the goal. The red descending segment and point change call out a fall of at least 10 percentage points between adjacent measured weeks, even if both weeks meet goal. An increase of the same size earns an emerald rise and gold burst. On those gains, a flag marks crossing goal and a crown marks a result strictly above every earlier measured week in the displayed range. The score tile still shows goal status, so an improving week below goal can carry a green gain badge. Missing data breaks the line. Motion stops after a brief cue and respects reduced motion. The separate **Also review** button opens the existing five-week concern for another KPI. The larger event buttons wrap within their week. Select a coaching, checklist, corrective or monitor icon to inspect the record. Impact arrows still compare the team with and without the employee.

Team Health checks the description and imported type for **Scorecard** and **Team meeting**. Capitalization, spaces, hyphens and plurals can vary. Every other session counts as **1:1 Coaching**, including missing and custom types. A session matching both special groups appears in both rows, with one contribution to the combined result. Open the details to read the original wording and any imported type. The optional **Roleplay or practice mentioned** filter checks imported descriptions for roleplay and practice wording. Open a cell to read the highlighted text. Plans and negations can match. Silence leaves practice unknown. This filter never creates a coaching type, changes an employee record or affects the Roster average.

In Employee View, search by employee and check the coach alongside the name. Include relevant coaching dates to select a session on a chart, compare before and after, then return to the full trend. Use **Start presentation** directly below the employee picker, or **Choose metrics and slides** to customize it. **Weekly ups and downs** shows gains in green and declines in red, with signed changes in percentage points. Overall change compares the first and last measured completed weeks. Weekly arrows require neighboring completed weeks. Missing weeks interrupt direction changes and a measured zero is valid. **First and latest week bars** remains available as an optional slide. Review markers distinguish reviewed, unreviewed and unknown records.

The scenario tool loads on first use. It retains its own window, exclusions, metric pairs and layout. Use **Use dashboard selection** to apply a single coach, lane and supported metric and week. A custom scenario can differ from the full-team Rep Details baseline. Open a person's coaching history and choose Rep Details, or select the person in the weekly breakdown. The original scenario calculation describes removal. The signed impact in the new reports describes inclusion.

Existing explicit Coaching Gaps goals take precedence over conflicting standard KPI Impact goals. Other saved standard goals carry forward. Custom pairs retain independent goals. No source workbook is rewritten.

## Reading the numbers

Overview displays eight completed weeks for every applicable KPI together, grouped by lane. Retail also displays Insurance and Commercial when measured in that window. Every card shows the fitted eight-week change used in Timelines alongside the difference between the last two completed weeks shown. Both use percentage points. The trend needs at least two measured weeks and can be sensitive to sparse coverage. A missing current or prior week leaves the weekly change unavailable. Choose a chart week or **Team impact** to open its roster sorted by signed impact. Select a signed value for the comparison with and without that employee. **Team health** opens weekly drivers for the selected primary metric.

- Weeks run Sunday through Saturday in local calendar time. A completed red week enters the 60-day window by its Saturday. Relevant documentation during that week or the following week earns credit. A documented response can count immediately. An unmatched week remains open until its deadline. An elapsed window without verified source coverage is unverified. If the export lacks coverage dates, confirm its actual covered interval under Opportunities. Recheck after a source change.
- Opportunities shows actual follow-up counts and the share coached in time among verified outcomes. Small samples are flagged below ten opportunities or three QA evaluations. Coach Rankings scores the percentage of measured red rep-weeks coached that week or the next, using the active coaching filters. One session can cover two adjacent red weeks. A single red week can earn a score. The separate streak count covers consecutive runs of at least two red weeks. Loaded coaching the week after the selected range can earn credit for the last red week.
- Team impact equals the pooled rate with the person minus the pooled rate without them. Missing comparison volume gives no impact. Weekly movement separates rate and volume-share effects. Transfers use dated weekly ownership where available. Ambiguous identities can limit attribution. Team-scoped session comparisons can have fewer measured weeks after a transfer.
- Cash uses consumer appointments and opportunities. Retail wipers use count and jobs. Referral uses accepted and asked, including the offered header alias. Quality uses measured evaluations.
- The coaching chart compares up to three complete weeks on either side and displays the coaching week for context. Other sessions can overlap. Observed change cannot establish causation.
- Employee reports expand chosen dates to whole reporting weeks. Turning points require two measured weeks on each side, adequate volume and a sustained change of at least five points. Presentation and print build an employee-only report. Use the explicit print button for a PDF. There is no new external sharing route.

## Verification

Run `node --test tests/*.test.cjs` and `node tests/coaching-gaps-workspace.browser.cjs` from CoachTools with Playwright available. Set CHROMIUM_PATH if needed. The browser test uses synthetic local imports, keyboard navigation, weekly evidence, the opportunity and session views, both lanes, a private print document, the historical KPI export and Back. The existing scope and reload browser tests cover live source and identity changes. Check a representative production export before relying on historical ownership or certifying coverage.
