# Period 5 Potential Shadowed Rules After Fix

Generated from all four production workbooks, 2026-06-28 through 2026-08-08, using rosterSync.__debug.analyzeCoverageCode.

## Observed Multiple Matches

- cc/D40: winner ER D/N >=40 at functions/rosterSync.js:421; all predicate matches: ER D/N >=40@421, generic source-area day@426. Result er/day.
- cc/D41: winner ER D/N >=40 at functions/rosterSync.js:421; all predicate matches: ER D/N >=40@421, generic source-area day@426. Result er/day.
- cc/D44: winner ER D/N >=40 at functions/rosterSync.js:421; all predicate matches: ER D/N >=40@421, generic source-area day@426. Result er/day.
- cc/D50: winner ER D/N >=40 at functions/rosterSync.js:421; all predicate matches: ER D/N >=40@421, generic source-area day@426. Result er/day.
- cc/DGC: winner exact DGC at functions/rosterSync.js:412; all predicate matches: exact DGC@412, broad GC@417, GC day variant@422. Result gc/day.
- cc/N40: winner ER D/N >=40 at functions/rosterSync.js:421; all predicate matches: ER D/N >=40@421, generic source-area night@427. Result er/night.
- cc/N41: winner ER D/N >=40 at functions/rosterSync.js:421; all predicate matches: ER D/N >=40@421, generic source-area night@427. Result er/night.
- cc/N44: winner ER D/N >=40 at functions/rosterSync.js:421; all predicate matches: ER D/N >=40@421, generic source-area night@427. Result er/night.
- cc/N50: winner ER D/N >=40 at functions/rosterSync.js:421; all predicate matches: ER D/N >=40@421, generic source-area night@427. Result er/night.
- cc/NGC: winner exact NGC at functions/rosterSync.js:413; all predicate matches: exact NGC@413, broad GC@417, GC night variant@423. Result gc/night.
- gc/DCC: winner exact DCC at functions/rosterSync.js:414; all predicate matches: exact DCC@414, broad CC@416, CC day variant@424. Result cc/day.
- gc/N50: winner ER D/N >=40 at functions/rosterSync.js:421; all predicate matches: ER D/N >=40@421, generic source-area night@427. Result er/night.
- gc/NCC: winner exact NCC at functions/rosterSync.js:415; all predicate matches: exact NCC@415, broad CC@416, CC night variant@425. Result cc/night.

## Unreachable or Shadowed Conditions

- DGC, NGC, DCC, and NCC intentionally match exact rules first at lines 412/413/414/415; later broad and variant predicates are shadowed for those exact codes. This is deliberate priority, not conflicting output.
- D40-D50 and N40-N50 match both the ER rule at line 421 and the generic D/N rules at 426/427; ER wins intentionally.
- classifyShift has a duplicate ED check after an earlier ED return; the later check is unreachable but output is unchanged. It was left untouched because it does not affect coverage classification.
- Broad contains-CC/contains-GC compatibility rules at 416/417 remain before generic cross-variant rules. Exact DGC/NGC/DCC/NCC are protected. No other observed Period 5 code is misclassified by this ordering; broader cleanup was not justified by workbook evidence.
