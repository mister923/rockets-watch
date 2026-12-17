# 16 September 2026 review: what was done

IDs match `jim-2026-09-16-requirements.md`. Every row marked "browser" is checked on the real page by
`npm run test:salvo:browser` at 1366x768, against a copy of the live event.

| IDs | Result | Checked by |
| --- | --- | --- |
| A1-A7 | One compact toolbar, one row of counts, one Full Field row. Columns start at 141 px instead of 565 px, so each has 370 to 590 px of cards on a 1366x768 laptop. | browser |
| B1-B4, B6, B7 | Every category lists its teams, in picker order. The picker stays pinned and jumps. Full Field always finds the team. | browser |
| B5 | COTS is split into (s) and (h) from the PR3 motor type, with a manual override. The competition category is unchanged. | browser, unit |
| C1-C3 | R and NR wording. REPORT never issues a radio. Returning one clears its serial number. | browser |
| D1 | Eight one-line titles. | browser |
| E1-E6 | Six headings in the order asked for, ordered by wait. Findings are kept on recall. | browser |
| F1 | Cause: the PR3 import wrote the motor type ("Solid") over the category of 114 teams. Import fixed, data repaired, one resolver used everywhere. | browser, unit, data migration |
| G1, G4-G7 | Panel laid out as asked. Plain zero. Same category list. No ABOUT. | browser |
| G2 | Any staff account, including Viewer, can add notes. A note shows its text and time only. | browser |
| G3 | Cause: letting go of a text selection outside the panel closed it and dropped the note. It stays open, and a half-typed note survives a reload. | browser |
| G8, G9 | Cause: each save sent the whole event, so one operator's save was thrown away when another saved first, and a full browser store fell back to sample teams. Saves now send only what changed, wait on the device when offline, and say "All changes saved". | browser, 16 save tests |
| H1 | F and NF, starting at NF, changed by hand. | browser |
| I1-I10 | Twenty solid pads, pinned request button and matrix, one row per pad, planning over an occupied pad, no drag and drop. | browser |
| J1-J8 | MS1 to MS4. MS1 was stuck as "launched" from an earlier flight. | browser |
| K1-K3 | H1 to H8, same behaviour as two-stage. Voice commands use the new names. | browser, voice tests |
| L1 | Every page checked at 1366x768 and 1440x900, light and dark, for clipped, tiny or faint text. | `npm run test:app` |
| L2 | Email and password sign-in, with an emailed code the first time. The shared code only opens the OBS overlay. | `npm run test:accounts:browser` |
| L3 | Sixteen everyday jobs done start to finish, from registration to certificates. | `npm run test:app:flows` |
| L4 | Launch routes per rocket type, for event administrators. | browser, unit |

## Choices made where the review left room
- 5K and 10K Liquids follow the hybrid route by default (confirmed by the owner; configurable).
- Pads A6, B6, C6 and D6 were removed. A team planned on one went back to FFSR COMPLETE.
- A note still being typed when the panel closes is saved as a note.
- The earlier values of every record changed by the data repair are kept in `field_review_archive`.

## Also changed
- Graphics cues need the Livestream role. A Stream Deck or Companion uses a button key made on `/companion`.
- Signing up no longer grants Viewer, because viewers can read team contacts.
- Signed-out visitors no longer receive contacts, notes, join codes or submissions.
- A captain can edit their team's details, rocket descriptions and photos. Division, motor, staging, altitude, pad and launch status stay with staff, because they decide where a team is on the board.
