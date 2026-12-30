# Signal Room and All-Star Research

## Open MyOne

Extract the entire CoachTools folder before launching. Double-click `index.html` for manual uploads in Edge or Chrome. To use the existing automatic storage-folder scan, run `START COACHTOOLS.bat` on a Windows computer with Node.js. Keep the folder together when transferring it.

1. Use **Clean Upload** to choose the report folder and scope, then **Update Data** for later refreshes. Inspect dates and any source warnings in **Data Manager**.
2. Under **Your Data View**, choose **Change**. The coach picker starts with teams of at least five distinct people in the latest reporting week of the newest Weekly Retail or Weekly Referral import. Choose **Show all coaches** to see smaller teams or older names. This is a picker filter. The view you apply determines the shared records tools receive.
3. Open **Signal Tool** for the usage and reporting workspace. Choose **Research** for All-Star, or **Did this help?** to go straight to coaching results.
4. On the desktop, press **?** and type a task. Try “same week”, “undated”, “Cash matching”, “directors” or “after 3 coachings”. Select the answer’s button to open the relevant tool. Finish or close an existing study first to keep its work intact.

Browser data and saved preferences depend on the browser profile and how the app was opened. Copying this folder does not move existing uploads. Back up datasets, teams, usage, map files and reports separately before changing computers. Keep workbooks and backups in approved internal locations.

## Qualtrics Usage

Signal loads **Weekly Retail**, **Weekly Referral**, **Documented Coaching** and **Checklist** in chunks from MyOne. Choose the lane and KPI at the top. **Sources & status** shows what was read, lets you check the owner column and accepts temporary local files. A local file is a separate input. Choose files containing only the people you want to include.

* **Import teams** accepts the earlier version of the team JSON, even before the first workbook arrives. **Merge** preserves existing team members. **Replace** uses the incoming definitions. Names with no match stay in Team Builder.
* Load Qualtrics Admin Usage Board exports with the **+** buttons or under **Periods**. Logins, Page Visits, Calls Listened and Specific Details can be read independently. Set inclusive start and end dates when the export omits them. A dash means unavailable. A measured zero stays zero.
* Select a team and search for one or more coaches. Choose **Before** and **After** independently. The table shows the After board. Select a coach for up to ten most visited named pages and the comparison with peers. **Back to overall** combines the current selection.
* **Match** opens the weekly owner search. Check the name, volume and date range, then save. Matches use email, full name, surname and first initial, then a close spelling match of at least 90%. Close ties and ambiguous accounts need review. Use **Periods → Back up usage** to keep the period data and saved connections.
* **Cash** pools Consumer Appointments over Consumer Opportunities. **Wipers** uses count over jobs for Retail and accepted over asked for Referral. Weekly performance normally uses complete Sunday–Saturday weeks within the board. If the whole board lacks matching full weeks but linked owners have stats, the automatic setting shows all weekly dates and labels the change in coverage. Choose **Options** for strict alignment. Dated trend tests never substitute the all-dates total.
* **Search terms** starts with “qualtrics”. Add words or phrases as tags, select any or all, or clear them to include all descriptions. Other active filters such as coaching type and dates still apply. **Sessions** and **Change** use the coaching date selection. **Usage trends** uses each dated export.
* Select **Change** or **Did this help?**. The calculation groups matching coaching sessions by owner, associate and week. It excludes the coaching week, then pools available counts in the three weeks before and after it. Both sides need volume. The smaller volume weights each pair’s change. Incomplete windows and unmeasured cases are identified. The improvement rate is the fraction of measured pairs that rose. One person may contribute more than one week. The peer comparison excludes associates with a matching coaching in that window, including the anchor week.
* **Activity per login** divides calls plus pages by logins using people with all three measures. Below the table, **Outliers** compares activity with the selected team. High and Low use the quartiles and 1.5 times the interquartile range with at least eight measured people. If the middle half is tied, any departure from that shared value is flagged. Page mix compares each coach’s distribution of named visits with the equally weighted average of other qualifying coaches. It requires five people with at least ten named visits each. Click a name to inspect the difference. A flag warrants a closer look.

## Build a study

Choose **All-Star → Research → Study Builder**. Start with the suggested sources or attach a CSV or Excel workbook. Check each header, matching key and date. Choose activity and result filters independently. Add a second matching key, a roster lookup or volume weighting under the optional controls. Use a stable shared employee ID where possible. A unique event ID must identify a single record.

| Question | Study setup |
| --- | --- |
| What follows coaching 3, 4 and 5? | **After a selected count**. Select Documented Coaching, enter `3, 4, 5`, and pick a Checklist outcome or a weekly performance measure. Choose days or weeks on either side. |
| What happens after each session? | Choose **Every event**. Keep one per key and period to avoid repeating the same follow-up for several sessions in a week. |
| How many warnings had three or more earlier coachings? | **Count earlier events**. Set Checklist as the result, choose a warning level, set `3` and **At least**. Use days or whole reporting weeks. The result day or week is excluded. |
| Did a Tuesday session coincide with a Sunday report? | **Same reporting week**. Set the first day of the reporting week. Shift result dates only when the published date represents another period. Count each outcome once per matching key and period. |
| Which roster members appear in an activity file? | **Match by person or key**. Leave the roster date empty. Use the dated side for a timeline, or attach the roster as an optional grouping in a dated study. |
| How often do correctives occur by coach? | **Coachings & correctives** shows period counts, weekly movement, warnings per 100 sessions and the share of sessions followed by a warning. Select a coach to inspect records and windows. |

**Warnings per 100 sessions** compares two totals. **Warning after coaching** checks whether the same person had a later qualifying warning under the same coach during the follow-up window. A single warning can fall within multiple session windows. Missing follow-up is reported separately. Neither figure establishes causation.

Rates from counts can pool volume or weight each observation equally. For a precomputed rate, choose the scale matching the source. Select a result to review the dates and rows behind it. Open **Skipped records and matching details** to inspect missing keys, dates, values, duplicates or incomplete windows. When a join cannot be measured, inspect available source counts. Save the setup to reuse its settings and export results to CSV. Reattach local workbooks when reopening a setup.

## Trends, strategies and reporting

* **Analytics → Trends & Analytics** ranks relationships. Choose Cash or another target, exclude categories or individual measures, and test same-week or lagged relationships. Review the paired observations, sample sizes, timing and adjusted values. Compare Pearson, Spearman, weekly changes and detrended results. Explore two-step paths and check the direct relationship between the endpoints. A path suggests a question for follow-up. Shared trends, seasonal effects, small samples and repeated tests can produce misleading associations.
* **Analytics → Usage trends** compares matching coaching counts or coaching share with activity and the selected KPI across coaches, periods or changes by coach. In Qualtrics Usage, open **What moves together?** to compare usage, improvement rate and coaching change.
* **Analytics → Trend Tracking** accepts dated worksheets and CSV files. Check the detected header, date or week, units and aggregation. Use a sum for counts, a weighted rate with a meaningful denominator, or skip an irrelevant field. Partial weeks are excluded initially. Try “What fell fastest in the last 10 weeks?”, “Compare Calls and Logins in 2025” or “Thanksgiving and Christmas in 2026”. Questions select local views and ranges. Replace example field names and years with those present in your data.
* Review streaks, reversals, halves, quartiles, monthly peaks, seasons and before/during/after holiday windows. The holiday calendar uses US dates. Add local events and adjust the number of weeks on each side. A repeated pattern requires at least two complete event windows. Missing periods stay visible as gaps.
* **Analytics → Most Successful Strategies** reads Save the Sale workbooks. Match the period and filters before comparing job types. The memo uses AIS Scheduled and sample counts. Light rapport groups day greetings and banter. Intentional rapport groups sports, local connection and weather. Tags can overlap. Low-volume cells are marked. Save a snapshot to retain the analysis and notes.
* **Reports → Build report** lets you filter director names, choose one or several, and build separate sections or a combined view. Validate the grouping field, rate calculation and volumes before exporting. Original datasets, maps, templates, settings and Correlations remain in the navigation tree.

## Local checks for maintainers

From the CoachTools directory, run `npm test` for the regression suite. Run `npm run test:signal-research` for the focused checks. The optional browser checks use `npm run test:signal-research:browser` with Playwright installed or `PLAYWRIGHT_MODULE` set to a local installation. Use `BROWSER_CHANNEL=msedge` for Edge. After changing the embedded report integration, regenerate it with `node build/bundle-signal-room.cjs` and verify with `node build/bundle-signal-room.cjs --check`.
