# Excel Forge

Open **Data Manager → Excel Forge** in CoachingTools. To use saved data in a flow, add **Pull from saved data** and choose a saved file, worksheet, and return columns. The file picker searches the reports retained by Data Manager. The current source entry follows the current import for that dataset. An archived entry refers to that specific retained import.

To build a roster report, choose **Match each cell in a range**, point it at the roster's name column (for example, worksheet `Roster` and range `A2:A`), and select the name column in the saved file to match against. Choose **Use the first match** to preserve one row per input cell, including gaps and names with no match. **Return all matches** expands the output for names with multiple results.

For a MyOne report, search by the uploaded filename or dataset name, such as MyOne2View / Documented Coaching or All Items / Checklist. Select the saved worksheet's date column before filtering by a fixed range or by the last N calendar days. A rolling filter includes the date of the run.

Choose **Worksheet cells** to fill a report down a column or across a row from the chosen starting cell. You can return unique values from a selected saved row or remove duplicate results from a lookup. **Flow variable** makes values available to later steps through references such as `{{savedData.value}}`, `{{savedData.rows}}`, and `{{savedData.count}}`. Give the result a dataset name to use it in later matching, filtering, or ranking steps. Add an export step to download the finished workbook.

Forge reads the source rows in batches when a flow runs, under the active CoachTools data scope. Setup shows saved metadata. If an older import lacks header metadata, choose **Read column headers** for that file. Existing Forge flows can be moved into CoachingTools through the Flow Library's JSON import.

Run `npm run build` from this directory after changing `src/`. The build refreshes the classic browser scripts used by both the local launcher and direct file opening. Run `npm test` to check the generated scripts and run the Forge tests.
