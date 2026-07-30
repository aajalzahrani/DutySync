# Period 5 Classification Audit After Fix

Workbooks: 4; period: 2026-06-28 through 2026-08-08; production schedule rows: 10290; distinct source/code combinations: 200.

## July 14 Result

- Day: CC 21, GC 15, ER 3, Total 39.
- Night: CC 20, GC 15, ER 4, Total 39.
- DAY CC (21): ABDULRAHMAN W (22616, D11); ANAS Z (22466, D39); CATHERINE M (5557, D5); EDGAR R (6192, D6); GIGI G (15420, D2); HAMID W (17572, D28); JERANDY B (6896, D35); JOUD (22475, D29); KRIS R (14960, D13); LAMA M (19674, D1); M. ELLAINE C (12544, D15); MARDIYA L (1575, D31); MARICEL M (5827, D9); MOHAMMED A A (240104, D20); MOHAMMED K (22603, D19); MUSLIH S (22661, D14); NABA (260021, D10); NORAH F (19479, D4); NORAH J (20204, D21); RAKAN Q (22620, D36); TAIF S (19648, D3).
- DAY GC (15): ABDULLAH A (17594, D2); BIANNI O (2959, D1); FAISAL NF (22480, D7); FATEMAH E (22537, D10); HAMAD WT (22465, D9); JAWAHER O (20096, DGC); KAYE L (8278, D11); M. GRACE D (5143, D17); MARAM H (19518, D8); MELINDA F (5555, D25); NAWAF M (22484, D13); NIHMA M (11685, D14); RAZAN F (20163, D28); ZAHRA A (19744, D3); ZAHRA AJ (20042, D23).
- DAY ER (3): IRENE M (11239, D44); SAHAR H (22536, D40); SHROUQ M (22643, D41).
- NIGHT CC (20): AFNAN M (19644, N36); ALHANOUF M (22623, N31); CARSUM U (7784, N29); DHAI S (20675, N14); FAISAL A (22496, N9); GLENDA G (12918, N2); HESSA S (17259, N39); JACKYLYN F (16080, N15); MAJED O (22481, N10); MOHAMMED A N (22579, N5); MOHAMMED N (20057, N35); NASSER D (18710, N4); NASSER H (18978, N6); NAWAF S M (22613, N1); NORAH A M (22890, N3); NUHA A (19673, N13); OMAR G (19721, N19); OMAR GO (7982, N28); WESAL N (22509, N11); YASIR A (20078, N20).
- NIGHT GC (15): ABDULRAHMAN D (20062, N7); AINNA I (9959, NGC); FAHAD T (20063, N11); GABRIAL Q (7983, N); HANIN S (21869, N10); LAYALY G (19682, N2); LAYAN S (20699, N13); MOHAMMED B (18050, N21); MOHAMMED P (15852, N3); NAWIRA L (1788, N9); NORAH S (17312, N23); SATHYAM J (14391, N25); SAUD Q (20010, N17); SAUD T (22553, N1); SHADEN F (19477, N28).
- NIGHT ER (4): AFNAN A (22626, N41); MARYAM H (22600, N40); OLIVER B (1999, N50); SHAHAD M (22646, N44).

## Classification Matrix

| Raw | Normalized | Source | Effective | Area | Shift | Category | Dashboard | Rule | Source | Occurrences | Employees |
|---|---|---|---|---|---|---|---|---|---|---:|---:|
| (blank) | (blank) | admin | admin | - | - | off | no | blank | functions/rosterSync.js:1172 | 96 | 9 |
| 9 | 9 | admin | admin | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 163 | 6 |
| 9B | 9B | admin | admin | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 30 | 1 |
| 9C | 9C | admin | admin | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 30 | 1 |
| EA | EA | admin | admin | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 7 | 1 |
| PB9 | PB9 | admin | admin | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 1 | 1 |
| V | V | admin | admin | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 51 | 4 |
| (blank) | (blank) | ambulatory | ambulatory | - | - | off | no | blank | functions/rosterSync.js:1172 | 718 | 45 |
| 9 | 9 | ambulatory | ambulatory | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 29 | 1 |
| 9D1 | 9D1 | ambulatory | ambulatory | - | day | educator9d | no | educator 9D | functions/rosterSync.js:395 | 26 | 1 |
| 9D2 | 9D2 | ambulatory | ambulatory | - | day | educator9d | no | educator 9D | functions/rosterSync.js:395 | 29 | 1 |
| 9D3 | 9D3 | ambulatory | ambulatory | - | day | educator9d | no | educator 9D | functions/rosterSync.js:395 | 30 | 1 |
| 9D4 | 9D4 | ambulatory | ambulatory | - | day | educator9d | no | educator 9D | functions/rosterSync.js:395 | 22 | 1 |
| 9D5 | 9D5 | ambulatory | ambulatory | - | day | educator9d | no | educator 9D | functions/rosterSync.js:395 | 29 | 1 |
| 9D6 | 9D6 | ambulatory | ambulatory | - | day | educator9d | no | educator 9D | functions/rosterSync.js:395 | 26 | 1 |
| 9D7 | 9D7 | ambulatory | ambulatory | - | day | educator9d | no | educator 9D | functions/rosterSync.js:395 | 28 | 1 |
| 9DA | 9DA | ambulatory | ambulatory | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 30 | 1 |
| 9EM | 9EM | ambulatory | ambulatory | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 30 | 1 |
| 9O | 9O | ambulatory | ambulatory | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 14 | 3 |
| 9P | 9P | ambulatory | ambulatory | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 29 | 1 |
| 9Q | 9Q | ambulatory | ambulatory | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 30 | 1 |
| 9Q1 | 9Q1 | ambulatory | ambulatory | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 30 | 1 |
| ACLS | ACLS | ambulatory | ambulatory | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 2 | 1 |
| BR1 | BR1 | ambulatory | ambulatory | - | day | bronchoscopy | no | clinic bronchoscopy | functions/rosterSync.js:397 | 27 | 2 |
| C1 | C1 | ambulatory | ambulatory | - | day | racd | no | clinic racd | functions/rosterSync.js:397 | 28 | 1 |
| CC | CC | ambulatory | cc | cc | day | cc | yes | ambulatory exact CC | functions/rosterSync.js:403 | 11 | 2 |
| DA | DA | ambulatory | ambulatory | - | - | other | no | no coverage rule | functions/rosterSync.js:378 | 1 | 1 |
| DA1 | DA1 | ambulatory | ambulatory | - | - | other | no | no coverage rule | functions/rosterSync.js:378 | 40 | 4 |
| DA2 | DA2 | ambulatory | ambulatory | - | - | other | no | no coverage rule | functions/rosterSync.js:378 | 42 | 4 |
| DA3 | DA3 | ambulatory | ambulatory | - | - | other | no | no coverage rule | functions/rosterSync.js:378 | 9 | 3 |
| EF | EF | ambulatory | ambulatory | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 5 | 1 |
| EL | EL | ambulatory | ambulatory | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 2 | 2 |
| GRADUATION | GRADUATION | ambulatory | ambulatory | - | - | other | no | no coverage rule | functions/rosterSync.js:378 | 14 | 14 |
| OC1 | OC1 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 4 | 2 |
| OC10 | OC10 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 9 | 3 |
| OC11 | OC11 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 5 | 2 |
| OC13 | OC13 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 8 | 3 |
| OC14 | OC14 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 11 | 5 |
| OC15 | OC15 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 6 | 3 |
| OC19 | OC19 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 14 | 4 |
| OC20 | OC20 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 5 | 2 |
| OC21 | OC21 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 18 | 6 |
| OC28 | OC28 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 4 | 2 |
| OC3 | OC3 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 5 | 2 |
| OC31 | OC31 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 9 | 5 |
| OC35 | OC35 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 16 | 5 |
| OC36 | OC36 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 4 | 2 |
| OC39 | OC39 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 2 | 1 |
| OC4 | OC4 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 2 | 1 |
| OC40 | OC40 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 4 | 3 |
| OC41 | OC41 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 5 | 3 |
| OC44 | OC44 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 10 | 3 |
| OC5 | OC5 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 7 | 3 |
| OC9 | OC9 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 10 | 5 |
| OG17 | OG17 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 3 | 1 |
| OG25 | OG25 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 1 | 1 |
| OG28 | OG28 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 1 | 1 |
| OG8 | OG8 | ambulatory | ambulatory | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 2 | 1 |
| P1 | P1 | ambulatory | ambulatory | - | day | pft | no | clinic pft | functions/rosterSync.js:397 | 29 | 3 |
| P11 | P11 | ambulatory | ambulatory | - | day | pft | no | clinic pft | functions/rosterSync.js:397 | 28 | 3 |
| P15 | P15 | ambulatory | ambulatory | - | day | pft | no | clinic pft | functions/rosterSync.js:397 | 30 | 3 |
| PMAH | PMAH | ambulatory | ambulatory | - | - | other | no | no coverage rule | functions/rosterSync.js:378 | 2 | 2 |
| RH1 | RH1 | ambulatory | ambulatory | - | day | pr | no | clinic pr | functions/rosterSync.js:397 | 25 | 1 |
| SL | SL | ambulatory | ambulatory | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 12 | 7 |
| V | V | ambulatory | ambulatory | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 318 | 29 |
| (blank) | (blank) | cc | cc | - | - | off | no | blank | functions/rosterSync.js:1172 | 2022 | 122 |
| 9 | 9 | cc | cc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 15 | 1 |
| 9A | 9A | cc | cc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 25 | 1 |
| 9A1 | 9A1 | cc | cc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 30 | 2 |
| 9A2 | 9A2 | cc | cc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 28 | 5 |
| 9C1 | 9C1 | cc | cc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 30 | 1 |
| 9CP1 | 9CP1 | cc | cc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 30 | 1 |
| 9N1 | 9N1 | cc | cc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 30 | 5 |
| 9OEM | 9OEM | cc | cc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 5 | 1 |
| 9P | 9P | cc | cc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 29 | 1 |
| 9P1 | 9P1 | cc | cc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 30 | 1 |
| AD | AD | cc | cc | cc | day | supervisorDay | no | supervisor day | functions/rosterSync.js:418 | 12 | 4 |
| AMB | AMB | cc | cc | - | day | ambulatory | no | clinic ambulatory | functions/rosterSync.js:397 | 2 | 1 |
| AN | AN | cc | cc | cc | night | supervisorNight | no | supervisor night | functions/rosterSync.js:419 | 42 | 4 |
| D | D | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 6 | 6 |
| D1 | D1 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 44 | 16 |
| D10 | D10 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 39 | 12 |
| D11 | D11 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 24 | 12 |
| D13 | D13 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 39 | 17 |
| D14 | D14 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 38 | 14 |
| D15 | D15 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 42 | 15 |
| D19 | D19 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 42 | 15 |
| D2 | D2 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 39 | 16 |
| D20 | D20 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 42 | 12 |
| D21 | D21 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 40 | 14 |
| D22 | D22 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 4 | 1 |
| D28 | D28 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 38 | 15 |
| D29 | D29 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 34 | 13 |
| D3 | D3 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 40 | 14 |
| D31 | D31 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 42 | 17 |
| D32 | D32 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 1 | 1 |
| D35 | D35 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 40 | 16 |
| D36 | D36 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 42 | 14 |
| D39 | D39 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 37 | 14 |
| D4 | D4 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 41 | 14 |
| D40 | D40 | cc | cc | er | day | er | yes | ER D/N >=40 | functions/rosterSync.js:421 | 41 | 11 |
| D41 | D41 | cc | cc | er | day | er | yes | ER D/N >=40 | functions/rosterSync.js:421 | 41 | 14 |
| D44 | D44 | cc | cc | er | day | er | yes | ER D/N >=40 | functions/rosterSync.js:421 | 41 | 16 |
| D5 | D5 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 32 | 12 |
| D50 | D50 | cc | cc | er | day | er | yes | ER D/N >=40 | functions/rosterSync.js:421 | 7 | 4 |
| D6 | D6 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 38 | 15 |
| D9 | D9 | cc | cc | cc | day | cc | yes | generic source-area day | functions/rosterSync.js:426 | 38 | 12 |
| DGC | DGC | cc | gc | gc | day | gc | yes | exact DGC | functions/rosterSync.js:412 | 15 | 9 |
| DL | DL | cc | cc | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 4 | 1 |
| DS | DS | cc | cc | cc | day | supervisorDay | no | supervisor day | functions/rosterSync.js:418 | 29 | 5 |
| EA | EA | cc | cc | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 14 | 2 |
| ED | ED | cc | cc | - | day | educationShift | no | education ED | functions/rosterSync.js:394 | 32 | 6 |
| EF | EF | cc | cc | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 65 | 12 |
| GRADUATION | GRADUATION | cc | cc | - | - | other | no | no coverage rule | functions/rosterSync.js:378 | 2 | 2 |
| MTL | MTL | cc | cc | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 42 | 1 |
| N | N | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 2 | 1 |
| N1 | N1 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 38 | 20 |
| N10 | N10 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 34 | 13 |
| N11 | N11 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 4 | 3 |
| N13 | N13 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 35 | 13 |
| N14 | N14 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 41 | 17 |
| N15 | N15 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 42 | 15 |
| N19 | N19 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 38 | 14 |
| N2 | N2 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 39 | 15 |
| N20 | N20 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 41 | 16 |
| N21 | N21 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 35 | 12 |
| N28 | N28 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 40 | 15 |
| N29 | N29 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 35 | 14 |
| N3 | N3 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 42 | 15 |
| N31 | N31 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 40 | 15 |
| N35 | N35 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 39 | 15 |
| N36 | N36 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 40 | 16 |
| N39 | N39 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 40 | 14 |
| N4 | N4 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 42 | 16 |
| N40 | N40 | cc | cc | er | night | er | yes | ER D/N >=40 | functions/rosterSync.js:421 | 42 | 14 |
| N41 | N41 | cc | cc | er | night | er | yes | ER D/N >=40 | functions/rosterSync.js:421 | 42 | 14 |
| N44 | N44 | cc | cc | er | night | er | yes | ER D/N >=40 | functions/rosterSync.js:421 | 37 | 14 |
| N5 | N5 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 40 | 16 |
| N50 | N50 | cc | cc | er | night | er | yes | ER D/N >=40 | functions/rosterSync.js:421 | 36 | 12 |
| N6 | N6 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 42 | 14 |
| N9 | N9 | cc | cc | cc | night | cc | yes | generic source-area night | functions/rosterSync.js:427 | 42 | 15 |
| NGC | NGC | cc | gc | gc | night | gc | yes | exact NGC | functions/rosterSync.js:413 | 10 | 6 |
| O12AD | O12AD | cc | cc | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 2 | 1 |
| O12DS | O12DS | cc | cc | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 5 | 1 |
| O12PD | O12PD | cc | cc | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 2 | 1 |
| O28 | O28 | cc | cc | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 15 | 2 |
| O31 | O31 | cc | cc | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 15 | 2 |
| OBR | OBR | cc | cc | - | - | orientee | no | orientee parser | functions/rosterSync.js:325 | 5 | 1 |
| PALS | PALS | cc | cc | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 2 | 2 |
| PD | PD | cc | cc | cc | day | supervisorDay | no | supervisor day | functions/rosterSync.js:418 | 12 | 4 |
| PN | PN | cc | cc | cc | night | supervisorNight | no | supervisor night | functions/rosterSync.js:419 | 42 | 4 |
| SL | SL | cc | cc | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 84 | 32 |
| V | V | cc | cc | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 539 | 39 |
| (blank) | (blank) | gc | gc | - | - | off | no | blank | functions/rosterSync.js:1172 | 1137 | 68 |
| 9A | 9A | gc | gc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 23 | 1 |
| 9AD | 9AD | gc | gc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 9 | 1 |
| 9P | 9P | gc | gc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 10 | 1 |
| 9PE | 9PE | gc | gc | - | day | adminDay | no | admin 9* | functions/rosterSync.js:430 | 56 | 2 |
| D | D | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 4 | 4 |
| D1 | D1 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 38 | 11 |
| D10 | D10 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 37 | 11 |
| D11 | D11 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 37 | 13 |
| D13 | D13 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 37 | 12 |
| D14 | D14 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 40 | 14 |
| D17 | D17 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 41 | 14 |
| D2 | D2 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 39 | 9 |
| D21 | D21 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 38 | 10 |
| D23 | D23 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 39 | 10 |
| D25 | D25 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 39 | 8 |
| D28 | D28 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 42 | 11 |
| D3 | D3 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 35 | 14 |
| D7 | D7 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 37 | 11 |
| D8 | D8 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 10 | 7 |
| D9 | D9 | gc | gc | gc | day | gc | yes | generic source-area day | functions/rosterSync.js:426 | 40 | 9 |
| DCC | DCC | gc | cc | cc | day | cc | yes | exact DCC | functions/rosterSync.js:414 | 19 | 9 |
| DS | DS | gc | gc | gc | day | supervisorDay | no | supervisor day | functions/rosterSync.js:418 | 41 | 3 |
| EA | EA | gc | gc | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 7 | 2 |
| EF | EF | gc | gc | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 49 | 9 |
| N | N | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 5 | 5 |
| N1 | N1 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 41 | 14 |
| N10 | N10 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 37 | 14 |
| N11 | N11 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 38 | 12 |
| N13 | N13 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 42 | 15 |
| N14 | N14 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 37 | 14 |
| N17 | N17 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 37 | 13 |
| N2 | N2 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 33 | 9 |
| N21 | N21 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 39 | 12 |
| N23 | N23 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 40 | 9 |
| N25 | N25 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 40 | 13 |
| N28 | N28 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 39 | 10 |
| N3 | N3 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 40 | 16 |
| N50 | N50 | gc | gc | er | night | er | yes | ER D/N >=40 | functions/rosterSync.js:421 | 4 | 2 |
| N7 | N7 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 36 | 10 |
| N8 | N8 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 1 | 1 |
| N9 | N9 | gc | gc | gc | night | gc | yes | generic source-area night | functions/rosterSync.js:427 | 42 | 11 |
| NCC | NCC | gc | cc | cc | night | cc | yes | exact NCC | functions/rosterSync.js:415 | 18 | 12 |
| NS | NS | gc | gc | gc | night | supervisorNight | no | supervisor night | functions/rosterSync.js:419 | 42 | 2 |
| SL | SL | gc | gc | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 53 | 21 |
| TO | TO | gc | gc | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 4 | 1 |
| V | V | gc | gc | - | - | leave | no | non-coverage/off | functions/rosterSync.js:396 | 284 | 20 |

## Required Classification Verification

- DGC -> GC Day and NGC -> GC Night through exact priority rules at functions/rosterSync.js:412-413.
- The full-period audit also proved DCC -> CC Day and NCC -> CC Night; NCC had 18 Night-sheet assignments previously shadowed by the broad CC Day rule and is fixed at lines 414-415.
- Bare D/N remain source-roster Day/Night through lines 426/427. Every D40-D50 and N40-N50 regression probe resolves to ER before the generic rules at line 421.
- DS is supervisor day; NS/AN/PN are supervisor night. O and OC prefixes remain orientee records. 9* remains admin and is excluded from regular CC/GC/ER totals.
- D/N25 and D/N28 remain GC Day/Night CCRT coverage, consistent with app/resourceDefaults.ts and app/schedulingEngine/production/schedulingCodeCatalog.ts.
- P1/P7/P11/P15, RH1, BR1, and C1 remain PFT/PR/Bronchoscopy/RACD clinic categories and are not regular CC/GC/ER counts.

## Unknown Codes

- ambulatory/DA: 1 occurrences, 1 employees; stored as other and surfaced by reconciliation warnings.
- ambulatory/DA1: 40 occurrences, 4 employees; stored as other and surfaced by reconciliation warnings.
- ambulatory/DA2: 42 occurrences, 4 employees; stored as other and surfaced by reconciliation warnings.
- ambulatory/DA3: 9 occurrences, 3 employees; stored as other and surfaced by reconciliation warnings.
- ambulatory/GRADUATION: 14 occurrences, 14 employees; stored as other and surfaced by reconciliation warnings.
- ambulatory/PMAH: 2 occurrences, 2 employees; stored as other and surfaced by reconciliation warnings.
- cc/GRADUATION: 2 occurrences, 2 employees; stored as other and surfaced by reconciliation warnings.

## Duplicate Employee/Date/Shift/Area

None.

## Cross-Coverage Employees

- ABDEL AZIS S (7990): gc -> cc; codes NCC; 1 assignments.
- AHMED M (22485): cc -> gc; codes DGC; 1 assignments.
- AINNA I (9959): cc -> gc; codes NGC; 3 assignments.
- AMAL S (19867): gc -> cc; codes NCC; 1 assignments.
- ANAS Z (22466): cc -> gc; codes DGC; 1 assignments.
- CATHERINE D (12542): gc -> cc; codes DCC; 2 assignments.
- FAISAL NF (22480): gc -> cc; codes DCC; 4 assignments.
- FRANCIS D (14657): gc -> cc; codes DCC; 2 assignments.
- GIGI G (15420): cc -> gc; codes DGC; 2 assignments.
- HAMAD WT (22465): gc -> cc; codes DCC; 1 assignments.
- HAMDI R (19697): ambulatory -> cc; codes CC; 7 assignments.
- HAMID W (17572): cc -> gc; codes DGC; 1 assignments.
- HANIN S (21869): gc -> cc; codes NCC; 1 assignments.
- JAWAHER O (20096): cc -> gc; codes DGC; 4 assignments.
- JOUD (22475): cc -> gc; codes DGC; 1 assignments.
- KRIS R (14960): cc -> gc; codes DGC; 2 assignments.
- LANIE R (8272): gc -> cc; codes DCC; 1 assignments.
- M. JEDDAHLYN P (10044): cc -> gc; codes NGC; 2 assignments.
- M. PURITA B (15084): cc -> gc; codes DGC; 1 assignments.
- MAZEN R (19703): gc -> cc; codes DCC; 2 assignments.
- MOHAMMAD F (19522): gc -> cc; codes NCC; 1 assignments.
- MOHAMMED P (15852): gc -> cc; codes NCC; 1 assignments.
- MUTLAQ E (22569): gc -> cc; codes NCC; 1 assignments.
- NASSER D (18710): cc -> gc; codes NGC; 1 assignments.
- NAWAF M (22484): gc -> cc; codes DCC; 4 assignments.
- OLIVER B (1999): gc -> cc; codes NCC; 4 assignments.
- OWEN L (15817): cc -> gc; codes NGC; 1 assignments.
- RAHAF A (20790): gc -> cc; codes NCC; 1 assignments.
- SAJEDAH A (22542): gc -> cc; codes DCC; 1 assignments.
- SALMA D (19836): ambulatory -> cc; codes CC; 4 assignments.
- SARAH S (17250): gc -> cc; codes NCC; 2 assignments.
- SATHYAM J (14391): gc -> cc; codes NCC; 1 assignments.
- SAUD T (22553): gc -> cc; codes NCC; 2 assignments.
- VICTOR B (11356): cc -> gc; codes NGC; 2 assignments.
- WESAL N (22509): cc -> gc; codes NGC; 1 assignments.
- YQEN A (20226): gc -> cc; codes NCC; 2 assignments.
- ZAHRA AJ (20042): gc -> cc; codes DCC; 2 assignments.
- ZAINAB M (20091): cc -> gc; codes DGC; 2 assignments.

## Suspicious Day/Night Sheet Mismatches

None after the NGC fix.

## Date and Workbook Safety

- All four production parsers resolve July 14 to Excel column R and date 2026-07-14.
- UTC, Asia/Riyadh, and America/Los_Angeles subprocess probes all resolve the same date and column; production date generation uses local date components, not toISOString slicing.
- Hidden rows/columns and merged/formula diagnostics remain in WORKBOOK_STRUCTURE_20260714.txt; production reads cell .v and derives dates from the period start when full date cells are unavailable.

## Snapshot and Dashboard Safety

- saveCoverageSummaries at functions/rosterSync.js:1172 rebuilds each source/date summary and writes it with merge:false at line 1320. Blank changes remove old arrays/counters and alter summaryHash.
- Each upload replaces only its own {date}_{rosterType} documents; other roster-type documents are untouched.
- Dashboard loads cc, gc, admin, and ambulatory documents, initially sums only stored counters, and uses arrays for staff lists. Event/manual-adjustment paths recalculate counters from deduplicated arrays; counters and arrays produced by this fixed import reconcile for July 14.
- Nearby risk left unchanged: OperationsDashboardScreen, EventsScreen, and officialScheduleExport infer ER for manual event codes only through 45, while roster import accepts 40 and above and this task validates through 50. Imported N50 is correct because its stored area is er; no evidence showed a 46-50 manual event, so this separate behavior was not changed in the focused importer patch.

## ID and Deduplication Risks

- Raw employeeId remains a string on parsed rows and staff members; 018347 remains raw 018347 while employeeIdNormalized is explicitly 18347.
- Production summary dedupe keys use date-list + area + normalized employee ID, not name. Cross-area assignments are not collapsed.
- Employees appearing in more than one source workbook: 0. Raw-ID-to-canonical collisions (different raw IDs mapping to one normalized ID): 0.
- Numeric counters increment before summary-array deduplication. Period 5 contains 0 duplicate employee/date/shift/area keys; see PERIOD5_DUPLICATES_AFTER_FIX.csv. This was not changed in the NGC patch because each duplicate requires business review before deciding whether the counter or duplicate row is authoritative.
