# Jim's database review, 16 September 2026: requirements

Source: "Comments on Matt's database 091626" (Word document). Every comment is about the `/salvo`
page and the team information panel. Each row is one checkable requirement.

## A. Top of the page
| ID | Requirement |
| --- | --- |
| A1 | Undo, Redo, then a narrower search bar, all in one row. |
| A2 | Import PR3, practice copy and similar controls as compact as possible; Import moves up a row. |
| A3 | Remove Earlier Stages / Later Stages; use the scroll bar. |
| A4 | Counts are one row: `104 - Not yet reported`. Small numerals. No detail lines under the counts. |
| A5 | Full Field at a Glance is one row: title, team count, SHOW / HIDE, colour key. |
| A6 | The two FFSR states (waiting, in review) share one colour and one key entry. |
| A7 | If space is still short: Undo, Redo, search, Hide/Unhide for the lower rows; Full Field is the next row. |

## B. NOT YET REPORTED
| ID | Requirement |
| --- | --- |
| B1 | Choosing any category shows its teams (only 10K SRAD-H worked). |
| B2 | Category order in the column equals the drop-down order. Teams in numerical order inside each category. |
| B3 | Category headings are always shown. Choosing a category jumps to it; the list itself does not change. |
| B4 | The drop-down stays pinned while the column scrolls. |
| B5 | Split 10K COTS and 30K COTS into (s) and (h). Same competition category, different route. From PR3 motor type, with manual override. |
| B6 | Add 5K Liquids and 10K Liquids. |
| B7 | Selecting a team in Full Field always finds and shows it, returning the drop-down to All categories. |

## C. Radios
| ID | Requirement |
| --- | --- |
| C1 | R reads "Radio Issued"; NR reads "No Radio". |
| C2 | REPORT leaves the radio at NR. Only a person changes it to R, from the FFSR column or the panel. |
| C3 | Returning the radio (to NR) clears the serial number. |

## D. Column titles
| ID | Requirement |
| --- | --- |
| D1 | One line each, capitals plus the count, same font as the drop-down: NOT YET REPORTED, FFSR IN PROGRESS, FFSR COMPLETE (SOLIDS), ON-DECK SALVO, SALVO ON THE PADS, RECOVERY IN PROGRESS, RECOVERY COMPLETE, POST-FLIGHT COMPLETE. No other text in the heading. |

## E. FFSR IN PROGRESS: six headings, nine groups, in this order
| ID | Requirement |
| --- | --- |
| E1 | SOLIDS - IN REVIEW: R/NR above `PASS -> FFSR COMPLETE` and `FAIL`. |
| E2 | SOLIDS - WAITING: START; ordered by wait; "Waiting 34m" with no list number; R/NR. Then recalled teams: RECALL -> REVIEW, no "failed" oval, finding kept, R/NR. |
| E3 | TWO-STAGE - AT PREP: R/NR above `PASS -> ON-DECK` and `FAIL`; no "at prep area" oval. |
| E4 | TWO-STAGE - TO PREP: PAD MGR OK -> PREP; ordered by wait; "Waiting 34m"; R/NR; no class oval or status sentence. Then failed teams: RECALL -> PREP, finding kept, R/NR. |
| E5 | HYBRIDS - AT PREP: as E3. Includes SRAD hybrids and COTS (h). |
| E6 | HYBRIDS - TO PREP: as E4. |

## F. Category integrity
| ID | Requirement |
| --- | --- |
| F1 | A category never changes or disappears as a team moves, and every place shows the same one. Find and fix the cause. |

## G. Information panel
| ID | Requirement |
| --- | --- |
| G1 | Team number font with a plain 0 (no dot or bar). |
| G2 | "OPERATIONS NOTES"; anyone with access can add one or more; box says ADD NOTE; no author, role or email on the note. |
| G3 | Notes are never lost, while typing or on close. Find and fix the cause. |
| G4 | Panel category list identical to the column drop-down. |
| G5 | GENERAL INFORMATION rows: (1) Motor designation, Brief launch announcement (wider); (2) Deployed payload check, Deployment location, Active controls check, Active controls text; (3) SRAD altimeter controls charges, Live video equipped, R/NR, range radio serial. All manually editable. |
| G6 | LAUNCH INFORMATION rows: Pad; "GPS LOCK ✓" / "NO GPS LOCK" with a small "Toggle Lock Status"; Say it; Launch announcement; then declared altitude and live video connection in one row. Remove the RSO / safety sentence. |
| G7 | Remove ABOUT at the bottom. |
| G8 | Every panel entry (altitude, serial, announcement...) survives closing the panel and closing the site. |
| G9 | Reopening the site never shows other or older data (team names changed on him). Make saving visible. |

## H. FFSR COMPLETE (SOLIDS)
| ID | Requirement |
| --- | --- |
| H1 | Replace R/NR with `F - Freq Assigned` / `NF - No Freq`, same look, starts at NF, changed by hand. |

## I. ON-DECK SALVO: solids
| ID | Requirement |
| --- | --- |
| I1 | Pads are A1-A5, B1-B5, C1-C5, D1-D5. |
| I2 | Remove "SALVO 9 - BUILDING". REQUEST PAD ACCEPTANCE pinned. |
| I3 | `SOLIDS X/Y SLOTTED` replaces the four bank headings. Y = 20 minus out-of-service pads. Team-name size font. |
| I4 | Pinned 4 x 5 matrix of pad boxes: pad name, then team number or a dot. Clicking toggles in / out of service. |
| I5 | One row per pad, all 20: "Select Team" or "Out of Service". |
| I6 | A pad can be filled on deck while a rocket is still on it in SALVO ON THE PADS. |
| I7 | No drag and drop anywhere on the page. |
| I8 | `<- FFSR COMPLETE` returns an on-deck team. |
| I9 | List entries start with the team number; no list numbering; no "+ drop or pick a team". |
| I10 | Slotted team not indented: `A1 - #59 RIT`, university, F/NF and `<- FFSR COMPLETE`, then `REQUEST TEAM -> PADS`. No R/NR. |

## J. ON-DECK: two-stage
| ID | Requirement |
| --- | --- |
| J1 | MS1 works: can be assigned and toggled. |
| J2 | Pads are MS1-MS4. |
| J3 | Heading is just TWO-STAGE PADS, larger. No count, no "sent individually" line. |
| J4 | Four rows: `MS2 [Select Team]` or `MS2 [Out of Service]`. |
| J5 | No class oval; no "on deck, no slot yet" text. |
| J6 | List: two-stage teams on deck, blank row, then every FFSR COMPLETE (SOLIDS) team. |
| J7 | Unslotted team: name, university, F/NF, `<- FFSR IN PROGRESS` (goes to TO PREP with RECALL -> PREP). |
| J8 | Slotted: `MS2 - #59 Team`, university, F/NF, `SEND TO MS2` and a down arrow back to the unslotted group. |

## K. ON-DECK: hybrids
| ID | Requirement |
| --- | --- |
| K1 | Pads are H1-H8. |
| K2 | Heading is HYBRID PADS, larger, no count. |
| K3 | Eight rows, otherwise exactly as J4-J8 (`SEND TO H2`). |

## L. Added by the owner
| ID | Requirement |
| --- | --- |
| L1 | Everything legible on a laptop (1366x768 and 1440x900): nothing clipped, overlapped or tiny. |
| L2 | A proper sign-in for people; no shared code on pages a person operates. |
| L3 | The rest of the application is tested and works. |
| L4 | Event administrators choose the route (solids, two-stage, hybrids) for each rocket type, in Competition Management under Launch routes. Standard routes are the defaults. Confirmed: 5K and 10K Liquids follow the hybrid route by default. |
