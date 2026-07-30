FINAL VERDICT

Dashboard result: **INCORRECT** for 2026-07-14 against the supplied four workbooks and captured Firestore documents.
Correct workbook-derived Day totals: CC 21, GC 15, ER 3, TOTAL 39.
Correct workbook-derived Night totals: CC 20, GC 15, ER 4, TOTAL 39.
Current production parser applied to the same Excel cells (before correcting NGC): Day CC 21, GC 16, ER 3, TOTAL 40; Night CC 20, GC 14, ER 4, TOTAL 38.
Captured Firestore/dashboard numeric totals: Day CC 21, GC 17, ER 3, TOTAL 41; Night CC 20, GC 14, ER 4, TOTAL 38.
Captured on-duty arrays independently reconcile to the numeric fields: Day CC 21, GC 17, ER 3; Night CC 20, GC 14, ER 4.
Evidence confidence: **High**. Production parser functions were executed directly from functions/rosterSync.js; workbook cells and captured Firestore JSON were compared row by row.

## Exact Cause and Safe Fix

There are two independent causes. First, rosterDailyCoverage/2026-07-14_gc contains FRANCIS D (14657, D21) while the supplied GC workbook has an empty 2026-07-14 cell at Day!R27. That stale row contributes the extra captured GC Day member.
Second, the broad GC rule at functions/rosterSync.js:413 executes before the explicit GC-night rule at line 419. AINNA I (9959) is on the CC workbook Night sheet at R16 with code NGC; the row's AT16 night-total formula includes the NG range, yet production returns GC Day at line 413. This shifts one valid employee from GC Night to GC Day.
Safe code fix: evaluate explicit D/N area variants before broad bare CC/GC cross-coverage, or restrict the broad branches to exact bare CC/GC. Keep bare CC and GC as Day. N50 remains ER Night through line 417; bare N remains source-area Night through line 423.
Safe data action after the code fix: re-import the supplied CC workbook to regenerate AINNA's classification and the supplied GC workbook to remove FRANCIS from July 14. Re-import is required; no direct Firestore edit is recommended.

## Workbook Date Mapping

- Period 5-June 28th to August 8th (CC).xlsx: production selected roster type cc; 2026-07-14 is column R. Gregorian cells are day values, so the importer derives the full date from the period title and column offset.
- Period 5-June 28th to August 8th (GC).xlsx: production selected roster type gc; 2026-07-14 is column R. Gregorian cells are day values, so the importer derives the full date from the period title and column offset.
- Period 5-June 28th to August 8th (Ambulatory-ED-Tech).xlsx: production selected roster type ambulatory; 2026-07-14 is column R. Gregorian cells are day values, so the importer derives the full date from the period title and column offset.
- Period 5-June 28th to August 8th (Admin-On Call).xlsx: production selected roster type admin; 2026-07-14 is column R. Gregorian cells are day values, so the importer derives the full date from the period title and column offset.
- The old scripts/extract-jul14-roster-audit.js:77 returned zero because it searched every cell for a full 2026-07-14 value. The workbooks do not store that full date in the July 14 header cell; production getDateColumns falls back to period start plus offset.

## Correct Excel Totals and Names

### Day
- CC (21): ABDULRAHMAN W (22616, D11); ANAS Z (22466, D39); CATHERINE M (5557, D5); EDGAR R (6192, D6); GIGI G (15420, D2); HAMID W (17572, D28); JERANDY B (6896, D35); JOUD (22475, D29); KRIS R (14960, D13); LAMA M (19674, D1); M. ELLAINE C (12544, D15); MARDIYA L (1575, D31); MARICEL M (5827, D9); MOHAMMED A A (240104, D20); MOHAMMED K (22603, D19); MUSLIH S (22661, D14); NABA (260021, D10); NORAH F (19479, D4); NORAH J (20204, D21); RAKAN Q (22620, D36); TAIF S (19648, D3)
- GC (15): ABDULLAH A (17594, D2); BIANNI O (2959, D1); FAISAL NF (22480, D7); FATEMAH E (22537, D10); HAMAD WT (22465, D9); JAWAHER O (20096, DGC); KAYE L (8278, D11); M. GRACE D (5143, D17); MARAM H (19518, D8); MELINDA F (5555, D25); NAWAF M (22484, D13); NIHMA M (11685, D14); RAZAN F (20163, D28); ZAHRA A (19744, D3); ZAHRA AJ (20042, D23)
- ER (3): IRENE M (11239, D44); SAHAR H (22536, D40); SHROUQ M (22643, D41)
### Night
- CC (20): AFNAN M (19644, N36); ALHANOUF M (22623, N31); CARSUM U (7784, N29); DHAI S (20675, N14); FAISAL A (22496, N9); GLENDA G (12918, N2); HESSA S (17259, N39); JACKYLYN F (16080, N15); MAJED O (22481, N10); MOHAMMED A N (22579, N5); MOHAMMED N (20057, N35); NASSER D (18710, N4); NASSER H (18978, N6); NAWAF S M (22613, N1); NORAH A M (22890, N3); NUHA A (19673, N13); OMAR G (19721, N19); OMAR GO (7982, N28); WESAL N (22509, N11); YASIR A (20078, N20)
- GC (15): ABDULRAHMAN D (20062, N7); AINNA I (9959, NGC); FAHAD T (20063, N11); GABRIAL Q (7983, N); HANIN S (21869, N10); LAYALY G (19682, N2); LAYAN S (20699, N13); MOHAMMED B (18050, N21); MOHAMMED P (15852, N3); NAWIRA L (1788, N9); NORAH S (17312, N23); SATHYAM J (14391, N25); SAUD Q (20010, N17); SAUD T (22553, N1); SHADEN F (19477, N28)
- ER (4): AFNAN A (22626, N41); MARYAM H (22600, N40); OLIVER B (1999, N50); SHAHAD M (22646, N44)

## Named Classification Proof

- AINNA I: Excel Period 5-June 28th to August 8th (CC).xlsx, Night!R16, ID 9959 -> 9959, raw "NGC", formatted "NGC", code NGC, gc/day, counted yes; Firestore rosterDailyCoverage/2026-07-14_cc, code NGC, gc/day. Workbook evidence: AT16 formula="COUNTIFS(B16:AQ16,\">=N\",B16:AQ16,\"<=N105\")+COUNTIFS(B16:AQ16,\">=NG\",B16:AQ16,\"<=NG105\")+COUNTIFS(B16:AQ16,\">=NA\",B16:AQ16,\"<=NA105\")+COUNTIF(B16:AQ16,\"NS\")+COUNTIF(B16:AQ16,\"NSG\")+COUNTIF(B16:AQ16,\"AN\")+COUNTIF(B16:AQ16,\"ANG\")+COUNTIF(B16:AQ16,\"PN\")+COUNTIF(B16:AQ16,\"PNG\")".
- JAWAHER O: Excel Period 5-June 28th to August 8th (CC).xlsx, Day!R30, ID 20096 -> 20096, raw "DGC", formatted "DGC", code DGC, gc/day, counted yes; Firestore rosterDailyCoverage/2026-07-14_cc, code DGC, gc/day. Workbook evidence: AR30 formula="COUNTIFS(B30:AQ30,\">=D\",B30:AQ30,\"<=D119\")+COUNTIFS(B30:AQ30,\">=DG\",B30:AQ30,\"<=DG119\")+COUNTIFS(B30:AQ30,\">=DA\",B30:AQ30,\"<=DA119\")+COUNTIFS(B30:AQ30,\">=M\",B30:AQ30,\"<=M119\")+COUNTIFS(B30:AQ30,\">=MG\",B30:AQ30,\"<=MG119\")+COUNTIFS(B30:AQ30,\">=MA\",B30:AQ30,\"<=MA119\")+COUNTIF(B30:AQ30,\"DS\")+COUNTIF(B30:AQ30,\"DSG\")+COUNTIF(B30:AQ30,\"MS\")+COUNTIF(B30:AQ30,\"MSG\")+COUNTIF(B30:AQ30,\"AD\")+COUNTIF(B30:AQ30,\"ADG\")+COUNTIF(B30:AQ30,\"PD\")+COUNTIF(B30:AQ30,\"PDG\")".
- OLIVER B: Excel Period 5-June 28th to August 8th (GC).xlsx, Night!R41, ID 1999 -> 1999, raw "N50", formatted "N50", code N50, er/night, counted yes; Firestore rosterDailyCoverage/2026-07-14_gc, code N50, er/night. Workbook evidence: AT41 formula="COUNTIFS(B41:AQ41,\">=N\",B41:AQ41,\"<=N119\")+COUNTIFS(B41:AQ41,\">=NG\",B41:AQ41,\"<=NG119\")+COUNTIFS(B41:AQ41,\">=NA\",B41:AQ41,\"<=NA119\")+COUNTIF(B41:AQ41,\"NS\")+COUNTIF(B41:AQ41,\"NSG\")+COUNTIF(B41:AQ41,\"AN\")+COUNTIF(B41:AQ41,\"ANG\")+COUNTIF(B41:AQ41,\"PN\")+COUNTIF(B41:AQ41,\"PNG\")".
- GABRIAL Q: Excel Period 5-June 28th to August 8th (GC).xlsx, Night!R28, ID 7983 -> 7983, raw "N", formatted "N", code N, gc/night, counted yes; Firestore rosterDailyCoverage/2026-07-14_gc, code N, gc/night. Workbook evidence: AT28 formula="COUNTIFS(B28:AQ28,\">=N\",B28:AQ28,\"<=N106\")+COUNTIFS(B28:AQ28,\">=NG\",B28:AQ28,\"<=NG106\")+COUNTIFS(B28:AQ28,\">=NA\",B28:AQ28,\"<=NA106\")+COUNTIF(B28:AQ28,\"NS\")+COUNTIF(B28:AQ28,\"NSG\")+COUNTIF(B28:AQ28,\"AN\")+COUNTIF(B28:AQ28,\"ANG\")+COUNTIF(B28:AQ28,\"PN\")+COUNTIF(B28:AQ28,\"PNG\")".
- Source-code branches: AINNA/NGC is incorrectly intercepted at functions/rosterSync.js:413 before the intended GC-night branch at 419; JAWAHER/DGC resolves to the correct GC Day result (explicit branch at 418 is shadowed but outcome is unchanged); OLIVER/N50 uses the ER >= 40 branch at 417; GABRIAL/N uses the generic source-area night branch at 423.

## Row-Level Differences

### firestore_missing_from_excel (1)
- FRANCIS D: Excel - -/-; Firestore D21 gc/day. no unmatched counted Excel row for same employee/date
### production_classification_error (1)
- AINNA I: Excel NGC gc/night; Firestore NGC gc/day. production classified day; workbook sheet and shift-total formula classify night

## Comparison Completeness

- In Excel but missing from Firestore: 0.
- In Firestore but missing from counted Excel: 1 (FRANCIS D).
- Same employee/date with wrong raw code: 0.
- Wrong Day/Night: 0 direct Excel-vs-Firestore differences, plus 1 shared importer/Firestore classification defect (AINNA I).
- Wrong CC/GC/ER area apart from that shift defect: 0.
- Duplicate counted Excel records: 0; duplicate Firestore on-duty records: 0.
- Unexpected/examined exclusions: 2 unclassified Ambulatory codes (BERMINA T DA1 at Ambulatory-ED-Tech!R110; RADZMA L DA2 at Ambulatory-ED-Tech!R111). Firestore also records these under other, so they do not cause the dashboard CC/GC/ER mismatch; their business meaning is not inferred here.
- Leading-zero IDs: 1 target-date employee row preserves the raw string (018347 -> canonical 18347, ABDULAZIZ Z, 9PE, counted no); no leading-zero on-duty mismatch was found.
- Date-column offset errors: 0. Every production parse maps 2026-07-14 to column R, with Gregorian header R9 raw numeric value 14.

## Excluded Excel Rows

- admin coverage tracked separately: 26
- clinic coverage tracked separately: 6
- education coverage tracked separately: 6
- empty shift cell: 67
- non-coverage/leave code: 49
- orientee tracked separately: 6
- supervisor coverage tracked separately: 5
- unclassified code: 2

## Source Versions

- cc: workbook=Period 5-June 28th to August 8th (CC).xlsx; Firestore sourceFile=Period 5-June 28th to August 8th (CC).xlsx; filename matches; production-derived 2026-07-14 summaryHash MATCHES.
- gc: workbook=Period 5-June 28th to August 8th (GC).xlsx; Firestore sourceFile=Period 5-June 28th to August 8th (GC).xlsx; filename matches; production-derived 2026-07-14 summaryHash DIFFERS.
- ambulatory: workbook=Period 5-June 28th to August 8th (Ambulatory-ED-Tech).xlsx; Firestore sourceFile=Period 5-June 28th to August 8th (Ambulatory-ED-Tech).xlsx; filename matches; production-derived 2026-07-14 summaryHash MATCHES.
- admin: workbook=Period 5-June 28th to August 8th (Admin-On Call).xlsx; Firestore sourceFile=Period 5-June 28th to August 8th (Admin-On Call).xlsx; filename matches; production-derived 2026-07-14 summaryHash MATCHES.
- Firestore records only sourceFile and the derived summaryHash, not an input workbook SHA-256. Therefore full-file byte identity cannot be proven from the capture; target-date production summary identity can be proven. The GC target-date summary differs, while the other three match.

## Production Parser and Dashboard Path

- app/components/RosterImport.tsx:521 reads the selected file as base64 and calls importScheduleManually at line 537.
- functions/index.js:2900 is the callable entry; functions/rosterSync.js:1529 reads the workbook and calls the production parser at line 430.
- functions/rosterSync.js:541 first attempts full Gregorian dates, then uses extractPeriodStartDate at line 745 plus the 42 column offsets. Employee identity is parsed from the column-A Name (ID) cell; all four July 14 cells map to R9/R.
- functions/rosterSync.js:1168 classifies and writes rosterDailyCoverage/{date}_{rosterType}. app/OperationsDashboardScreen.tsx:835 loads those documents, buildCoverageDay at line 934 sums numeric area fields, and collectOnDutyStaff at line 1141 builds the member lists.

## Production Runtime Path

RosterImport.importRosterFile -> callable importScheduleManually -> importScheduleFromBase64 -> workbook type inference -> parseWorkbook -> getDateColumns -> analyzeCoverageCode -> saveCoverageSummaries -> rosterDailyCoverage/{date}_{rosterType} -> OperationsDashboardScreen.loadCoverageDocsByDates/buildCoverageDay.

The older parseWorkbook implementation remaining in RosterImport.tsx is not called by the current manual upload path; manual upload sends the workbook to the callable.
