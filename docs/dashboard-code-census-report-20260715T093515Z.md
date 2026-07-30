# Dashboard Roster Code Census

Generated: 2026-07-15T09:35:15.046Z

Scope: project-local roster workbooks, audit CSV/eligible roster JSON files, and selected production code definitions. No Firebase or OneDrive access occurred. Employee names and IDs were not retained.

## Summary

- Files scanned: 23
- Workbook files scanned: 6
- Unique codes observed in roster/audit data: 157
- Unique codes including source-only definitions: 172
- Unknown/unclassified observed codes: 0

## All Unique Codes

`9`, `9A`, `9A1`, `9A2`, `9AD`, `9B`, `9C`, `9C1`, `9CP1`, `9D1`, `9D2`, `9D3`, `9D4`, `9D5`, `9D6`, `9D7`, `9DA`, `9EM`, `9N1`, `9O`, `9OEM`, `9P`, `9P1`, `9PE`, `9Q`, `9Q1`, `ACL`, `ACLS`, `AD`, `AMB`, `AN`, `BL`, `BR1`, `C1`, `CC`, `D`, `D1`, `D2`, `D3`, `D4`, `D5`, `D6`, `D7`, `D8`, `D9`, `D10`, `D11`, `D13`, `D14`, `D15`, `D17`, `D19`, `D20`, `D21`, `D22`, `D23`, `D25`, `D28`, `D29`, `D31`, `D32`, `D35`, `D36`, `D39`, `D40`, `D41`, `D44`, `D50`, `DA`, `DA1`, `DA2`, `DA3`, `DCC`, `DGC`, `DL`, `DS`, `EA`, `ED`, `EF`, `EL`, `FD`, `GC`, `GRADUATION`, `HL`, `ML`, `MTEL`, `MTL`, `N`, `N1`, `N2`, `N3`, `N4`, `N5`, `N6`, `N7`, `N8`, `N9`, `N10`, `N11`, `N13`, `N14`, `N15`, `N17`, `N19`, `N20`, `N21`, `N23`, `N25`, `N28`, `N29`, `N31`, `N35`, `N36`, `N39`, `N40`, `N41`, `N44`, `N50`, `NCC`, `ND`, `NGC`, `NS`, `O`, `O12AD`, `O12DS`, `O12PD`, `O28`, `O31`, `OBR`, `OC1`, `OC3`, `OC4`, `OC5`, `OC9`, `OC10`, `OC11`, `OC13`, `OC14`, `OC15`, `OC19`, `OC20`, `OC21`, `OC28`, `OC31`, `OC35`, `OC36`, `OC39`, `OC40`, `OC41`, `OC44`, `OFF`, `OG8`, `OG17`, `OG25`, `OG28`, `OT`, `P1`, `P7`, `P11`, `P15`, `PALS`, `PB9`, `PD`, `PL`, `PMAH`, `PN`, `PTL`, `RH1`, `SL`, `TO`, `UL`, `V`

## Codes Beginning With 9

`9`, `9A`, `9A1`, `9A2`, `9AD`, `9B`, `9C`, `9C1`, `9CP1`, `9D1`, `9D2`, `9D3`, `9D4`, `9D5`, `9D6`, `9D7`, `9DA`, `9EM`, `9N1`, `9O`, `9OEM`, `9P`, `9P1`, `9PE`, `9Q`, `9Q1`

## Approximate 07:00-16:00 Codes

Derived from current classifier behavior, not approved business meaning.

`9`, `9A`, `9A1`, `9A2`, `9AD`, `9B`, `9C`, `9C1`, `9CP1`, `9D1`, `9D2`, `9D3`, `9D4`, `9D5`, `9D6`, `9D7`, `9DA`, `9EM`, `9N1`, `9O`, `9OEM`, `9P`, `9P1`, `9PE`, `9Q`, `9Q1`, `BR1`, `C1`, `CC`, `ED`, `P1`, `P11`, `P15`, `RH1`

## Requested Fragments

Codes containing ED, BR, RH, C, or P:

`9C`, `9C1`, `9CP1`, `9P`, `9P1`, `9PE`, `ACLS`, `BR1`, `C1`, `CC`, `DCC`, `DGC`, `ED`, `NCC`, `NGC`, `O12PD`, `OBR`, `OC1`, `OC3`, `OC4`, `OC5`, `OC9`, `OC10`, `OC11`, `OC13`, `OC14`, `OC15`, `OC19`, `OC20`, `OC21`, `OC28`, `OC31`, `OC35`, `OC36`, `OC39`, `OC40`, `OC41`, `OC44`, `P1`, `P11`, `P15`, `PALS`, `PB9`, `PD`, `PMAH`, `PN`, `RH1`

## Unknown Or Unclassified

None

## Classification Conflicts

- `9D1`: RosterImport coverage analysis differs from rosterSync
- `9D2`: RosterImport coverage analysis differs from rosterSync
- `9D3`: RosterImport coverage analysis differs from rosterSync
- `9D4`: RosterImport coverage analysis differs from rosterSync
- `9D5`: RosterImport coverage analysis differs from rosterSync
- `9D6`: RosterImport coverage analysis differs from rosterSync
- `9D7`: RosterImport coverage analysis differs from rosterSync
- `D50`: RosterImport coverage analysis differs from rosterSync; official export area=cc; rosterSync area=cctt_bronch; rosterSync treats code >=40 as ER; Events/export ER range stops at 45
- `DA`: useRoster shift=OTHER; rosterSync shift=DAY_SHIFT; RosterImport coverage analysis differs from rosterSync
- `DA1`: useRoster shift=OTHER; rosterSync shift=DAY_SHIFT; RosterImport coverage analysis differs from rosterSync
- `DA2`: useRoster shift=OTHER; rosterSync shift=DAY_SHIFT; RosterImport coverage analysis differs from rosterSync
- `DA3`: useRoster shift=OTHER; rosterSync shift=DAY_SHIFT; RosterImport coverage analysis differs from rosterSync
- `DCC`: useRoster shift=OTHER; rosterSync shift=DAY_SHIFT; RosterImport coverage analysis differs from rosterSync; rosterSync has explicit composite handling; RosterImport lacks the same exact branches
- `DGC`: useRoster shift=OTHER; rosterSync shift=DAY_SHIFT; RosterImport coverage analysis differs from rosterSync; rosterSync has explicit composite handling; RosterImport lacks the same exact branches
- `N50`: RosterImport coverage analysis differs from rosterSync; official export area=cc/gc; rosterSync area=cctt_bronch; rosterSync treats code >=40 as ER; Events/export ER range stops at 45
- `NCC`: useRoster shift=OTHER; rosterSync shift=NIGHT_SHIFT; RosterImport coverage analysis differs from rosterSync; rosterSync has explicit composite handling; RosterImport lacks the same exact branches
- `NGC`: useRoster shift=OTHER; rosterSync shift=NIGHT_SHIFT; RosterImport coverage analysis differs from rosterSync; rosterSync has explicit composite handling; RosterImport lacks the same exact branches
- `O`: rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `O12AD`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `O12DS`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `O12PD`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `O28`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `O31`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OBR`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC1`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC3`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC4`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC5`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC9`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC10`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC11`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC13`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC14`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC15`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC19`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC20`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC21`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC28`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC31`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC35`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC36`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC39`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC40`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC41`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OC44`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OG8`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OG17`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OG25`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OG28`: useRoster shift=OTHER; rosterSync shift=OFF; rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `OT`: rosterSync parses orientee metadata; RosterImport coverage analyzer does not
- `P7`: RosterImport coverage analysis differs from rosterSync

## 9-Duty-Equivalent Candidates

These candidates are not automatically approved.

| Code | Evidence status |
|---|---|
| `9` | confirmed by existing code; observed in roster; requires owner decision |
| `9A` | confirmed by existing code; observed in roster; requires owner decision |
| `9A1` | confirmed by existing code; observed in roster; requires owner decision |
| `9A2` | confirmed by existing code; observed in roster; requires owner decision |
| `9AD` | confirmed by existing code; observed in roster; requires owner decision |
| `9B` | confirmed by existing code; observed in roster; requires owner decision |
| `9C` | confirmed by existing code; observed in roster; requires owner decision |
| `9C1` | confirmed by existing code; observed in roster; requires owner decision |
| `9CP1` | confirmed by existing code; observed in roster; requires owner decision |
| `9D1` | confirmed by existing code; observed in roster; ambiguous; requires owner decision |
| `9D2` | confirmed by existing code; observed in roster; ambiguous; requires owner decision |
| `9D3` | confirmed by existing code; observed in roster; ambiguous; requires owner decision |
| `9D4` | confirmed by existing code; observed in roster; ambiguous; requires owner decision |
| `9D5` | confirmed by existing code; observed in roster; ambiguous; requires owner decision |
| `9D6` | confirmed by existing code; observed in roster; ambiguous; requires owner decision |
| `9D7` | confirmed by existing code; observed in roster; ambiguous; requires owner decision |
| `9DA` | confirmed by existing code; observed in roster; ambiguous; requires owner decision |
| `9EM` | confirmed by existing code; observed in roster; requires owner decision |
| `9N1` | confirmed by existing code; observed in roster; requires owner decision |
| `9O` | confirmed by existing code; observed in roster; requires owner decision |
| `9OEM` | confirmed by existing code; observed in roster; requires owner decision |
| `9P` | confirmed by existing code; observed in roster; requires owner decision |
| `9P1` | confirmed by existing code; observed in roster; requires owner decision |
| `9PE` | confirmed by existing code; observed in roster; requires owner decision |
| `9Q` | confirmed by existing code; observed in roster; requires owner decision |
| `9Q1` | confirmed by existing code; observed in roster; requires owner decision |
| `BR1` | confirmed by existing code; observed in roster; requires owner decision |
| `C1` | confirmed by existing code; observed in roster; requires owner decision |
| `ED` | confirmed by existing code; observed in roster; requires owner decision |
| `P1` | confirmed by existing code; observed in roster; requires owner decision |
| `P7` | confirmed by existing code; ambiguous; requires owner decision |
| `P11` | confirmed by existing code; observed in roster; requires owner decision |
| `P15` | confirmed by existing code; observed in roster; requires owner decision |
| `RH1` | confirmed by existing code; observed in roster; requires owner decision |

## Owner Decisions

- Approve or reject every source/roster-observed code in the candidate table.
- Decide whether source-only `P7` is valid despite no roster occurrence in the scanned files.
- Resolve composite area-code and ER-range classifier conflicts before dashboard reorganization.
