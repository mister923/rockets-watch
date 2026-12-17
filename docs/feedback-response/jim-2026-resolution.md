# Jim feedback resolution — September 5, 2026

Coverage: all 17 captured Jim messages from July 20 through September 5, 2026 (last message August 17), decomposed into 67 tracked points. Source message links and dates are in [the inventory](jim-2026-inventory.md). Personal text, access codes and raw chat are not published in the public report.

Base: `feat/competition-management-platform` at `c0cbd23`, fetched and fast-forward pulled from origin before implementation. Existing unrelated `obs/install-move.sh` changes were preserved.

Deployment: September 5, 2026, Cloudflare Worker version `56115e9e-2044-410a-a451-2463c70fa6c1` at https://app.rockets.watch. Migrations 0013–0015 applied. Source changes remain in this working tree (not committed or pushed).

## Item-by-item resolution

| ID | Feedback | Disposition | Resolution |
| --- | --- | --- | --- |
| J01 | Safer review privileges | Implemented | Removed reviewer bootstrap administrator escalation; existing global review grants migrate to event-scoped RSO. Other users receive viewer access. |
| J02 | Category persists and routes | Implemented | Validated category edits persist and take precedence over stale propulsion/staging metadata in Salvo and Ops pad routing. |
| J03 | Category ordering | Implemented | Not-reported cards sort by category, then numeric team number. |
| J04 | Category jump/filter | Implemented | Category filter narrows the not-reported list; team search still jumps to matching cards. |
| J05 | Two-action salvo | Implemented | Request pad acceptance, then Accept → Pads. Acceptance validates the entire requested handoff before transferring. |
| J06 | Single-team handoff | Implemented | Request This Team → Pad uses the same one-request/one-acceptance cycle. |
| J07 | Solid replacements | Implemented | Individual solid replacements can move without waiting for another whole salvo. |
| J08 | Readable horizontal board | Implemented | Fixed readable column widths, horizontal scrolling, stage-navigation buttons, wrapping school names, and internal vertical scrolling. |
| J09 | Legible numerals | Implemented | Operational labels, categories, pad labels, counts and controls use readable system sans-serif fonts. |
| J10 | Collapsible field summary | Retained | Full Field at a Glance remains collapsible and counts teams rather than auxiliary recovery sections. |
| J11 | Wilson pad identity | Retained | Solid/two-stage cards use existing physical pad IDs and labels; no separate team-pad inventory is created. Existing A1–D6 and MS1–MS3 assignments are preserved. |
| J12 | Hybrid launcher ordering | Implemented | Hybrid banks display as a single ordered own-launcher area. Underlying pad IDs and assignments remain unchanged. |
| J13 | Redundant on-pad oval | Implemented | Removed the extra ON PAD badge from occupied pad cards; column and pad already identify the state. |
| J14 | Flight-card receipt gate | Considered | No additional receipt checkbox or gate was added, following the stated preference against more operator steps. Declared altitude has its own field. |
| J15 | Merged review/waiting | Implemented | Active FFSR reviews appear above waiting and recall in one column. |
| J16 | Remove table numbers | Implemented | Removed table selection and table-number/count presentation from Salvo. Physical pads remain distinct. |
| J17 | Readable category/pad labels | Implemented | Category and pad text uses readable sans-serif sizing; columns no longer compress to fit all stages. |
| J18 | Overnight range radios | Implemented | Range-radio return/reissue does not move a team or reset its review/queue/pad state; issue/return history and optional serial persist. |
| J19 | Recovery radios by crew | Implemented | Each rocket, booster and deployed-payload section has its own explicit channel/radio record. |
| J20 | Overnight recovery radios | Implemented | Return/reissue a waiting or recovered section's radio without changing its recovery progress; previous serial/history are retained. |
| J21 | Optional radio serials | Implemented | Team detail exposes range and per-section recovery serial fields. No serial is required to operate. |
| J22 | Simple review cards | Implemented | Full school/team names and pass/fail controls remain on active review cards. |
| J23 | Remove review timer/re-review | Implemented | Removed elapsed review timers and RE-REVIEW badges, including the prep-area path. |
| J24 | Waiting review controls | Implemented | Waiting cards show full names, wait time, Start Review and range-radio R/NR. |
| J25 | Recall finding | Retained | Sent-back cards retain findings and Recall Review below waiting; the prep path also retains recall. |
| J26 | No duplicate active-review radio control | Implemented | Active review cards omit the extra radio toggle; radio management remains in the appropriate waiting/queue/detail locations. |
| J27 | Queue identity and radio | Implemented | Queue cards show full university/team identity, competition category and R/NR. |
| J28 | Remove 70cm priority cue | Implemented | Removed the 70cm-only queue cue; transmitter detail remains informational. |
| J29 | Undo/redo | Implemented | Thirty local undo states; synchronous service changes coalesce into one action. New edits clear redo. Remote updates clear local history to avoid undoing another operator. |
| J30 | Explicit recovery channels | Implemented | Choose NR, 5, 6 or 7 separately per section. No automatic rotation. Explicit legacy channels remain visible until returned/reassigned. |
| J31 | Recovery waiting time | Implemented | Waiting recovery shows time since launch and Dispatch for each section. |
| J32 | Recovery channel sorting | Implemented | Waiting and out lists sort by channel, then team number; NR comes last. |
| J33 | Back empty / stop searching | Implemented | Back Empty clears that section's dispatch and returns it to waiting, retaining active frequencies and incrementing its attempt count. |
| J34 | No stale out entry | Implemented | Cleared per-section dispatch takes priority over the legacy flight-wide timestamp, preventing a phantom out card. |
| J35 | Out-card controls | Implemented | Out cards show channel, elapsed time, Back Empty and Recovered. |
| J36 | No out-card R/NR | Implemented | Out cards omit radio reassignment. Use Back Empty to return to waiting before collecting radios overnight. |
| J37 | Release recovered section frequencies | Implemented | Recovering a section stamps surrender only on that section's transmitters; the frequency board immediately frees those reservations. |
| J38 | Recovered actions | Implemented | Recovered cards show radio control and Post-flight completion, with no search-again or frequencies-hot action. |
| J39 | Inactive unrecovered ordering | Implemented | Unrecovered waiting entries with NR sort after active channel entries; no false recovered state is assigned. |
| J40 | Separate physical sections | Implemented | Rocket is always present; booster derives from staging/category and payload from deployed-payload data, even without a radio. Declared radio sections and existing flight section records are preserved. |
| J41 | Independent section lifecycle | Implemented | Dispatch, radio/channel, search attempts, recovery, frequency release and postflight are independent. Frequency desk keeps auxiliary transmitters visible even after main-rocket completion. |
| J42 | Rocket-only completion counts | Implemented | Main rocket determines recovered/postflight-complete summary state. Auxiliary sections do not multiply team counts. |
| J43 | Auxiliary postflight disappears | Implemented | Completing a returned-radio auxiliary section removes only that section's recovery card. |
| J44 | General / launch / results panel | Implemented | The expandable team panel groups PR3/general information, LCO/announcer information and editable flight results. |
| J45 | PR3 source and editing | Implemented | Normalized CSV/JSON import supports reviewed field patches against existing team/rocket IDs, including section declarations. Exact mapping is documented below; no arbitrary workbook columns or absent values are guessed. |
| J46 | Team and rocket identity | Implemented | Team/school/location, process stage, rocket, category and motor remain available in team details; normalized import supports the corresponding editable inputs. |
| J47 | Payload/control/altimeter attributes | Implemented | Added deployed payload, deployment description, active controls and SRAD charge-altimeter fields to import and detail editing. |
| J48 | Flight-card versus simulation altitude | Implemented | Dedicated flightCardAltitudeFt on assignment/flight; launch carries the declaration forward. PR3/OpenRocket prediction is not substituted for it. |
| J49 | LCO pad/GPS information | Implemented | Launch information shows pad and explicit GPS-lock confirmation. A GPS report is not presented as an independent safety certification. |
| J50 | Video capability and live status | Implemented | PR3 capability is separate from Connected / No signal / Not checked. Media-role edits are restricted to video status; other open panels refresh from durable state. |
| J51 | Pronunciation | Retained | Pronunciation appears in launch information and is editable through normalized import / existing team management. |
| J52 | Brief launch announcement | Implemented | Added a PR3/importable, editable launch-announcement field and displayed it for the announcer. |
| J53 | Shared RSO notes | Implemented | Role-gated shared note entry remains prominent; safety/wind notes update in other open panels after durable save. |
| J54 | Separate announcer/prep operators | Implemented | Authenticated viewers can open team details; pad/queue/launch/media roles retain distinct write permissions. Three-second durable refresh and atomic revision checks protect concurrent operators. |
| J55 | Result narrative | Implemented | Flight result / observations is editable after a flight exists. |
| J56 | Declared/actual altitude and damage | Implemented | Independent declared altitude, actual altitude and damage summary fields; numeric inputs reject negative/non-finite values. |
| J57 | Rocket GPS coordinates | Implemented | Editable flight-result coordinates field, separate from the launch GPS-lock confirmation. |
| J58 | Optional postflight spreadsheet import | Implemented | CSV preview supports the supplied header shape, quoted commas/newlines and team/date matching; ambiguous or missing flights stop the entire import. No historical records were imported into the live competition. |
| J59 | Larger detail panel | Implemented | Panel expands to 1000px / 96vw, scrolls vertically, wraps text and keeps transmitter tables horizontally scrollable. |
| J60 | Cross-role rehearsal | Prepared | A repeatable rehearsal is documented below. No external meeting was arranged and no participants were messaged. |
| J61 | Current review URL | Documented | Launch Ops: /salvo; frequency desk: /freq; sign-in: /login. This report is linked from the import panel. |
| J62 | Flyer of record | Implemented | Flyer of record appears in general information, with an explicit Not supplied value and normalized import support. |
| J63 | Personal correspondence | Recorded | Non-software correspondence was logged privately; no code change or reply on the owner's behalf. |
| J64 | Usable verified-email viewing | Implemented | Successful verification creates event viewer access. Disabled users and invalid/expired/consumed codes are rejected. |
| J65 | One account sign-in | Implemented | Human operator pages use email sign-in and verified viewer access. Machine/OBS surfaces retain their existing display-code compatibility and also accept signed-in accounts; the display gate links clearly to email sign-in and never grants account editing rights. |
| J66 | Safe reset / new launch | Implemented | Practice Copy clones the event locally and Reset Practice clears only that browser's practice operations. A separate shared launch uses a new event; duplicate event IDs are rejected and the creator receives scoped administration. |
| J67 | Ready-for-review notice | Documented | Frequency desk and launch workflow are listed here for review. No Discord reply was sent. |

## Verification

- `npm run test:feedback`: workflow/import/roles regression checks, production authentication/account checks, atomic revision and media-scope checks.
- `npm run test:feedback:browser`: isolated Edge walkthrough with mocked API; category persistence, undo/redo, two-stage launch, independent recovery, back-empty, editable results, scrolling, practice isolation, viewer restrictions and media updates.
- `npm run test:db`: 31 passed; `npm run test:auth`: 18 passed; `npm run test:scoring`: 38 passed. Windows-only test import paths were repaired.
- Client production build and Worker typecheck. Existing large-bundle warnings remain.
- Production backup: ignored local `.gstack/rocket-broadcast-before-jim-feedback-20260905.sql` (136,687,007 bytes). No live event reset, roster import, flight mutation, test email or Discord message was performed.
- Post-deployment read-only smoke check passed: `/login`, `/salvo`, `/freq` and the 67-item public report return HTTP 200; anonymous users/memberships/invites and auth/me return 401. The deployed JS asset matches the local production build. All 147 teams, 147 rockets, 35 pads, 69 assignments and 12 flights match the pre-change snapshot exactly. Jim has one `rso` membership scoped to `irec-2026`, no global grant; one duplicate is archived.

## Data mapping and limitations

Import uses **Import PR3 / post-flight data** on the Salvo board. Preview exact patches, resolve every error, then Apply Reviewed Import. A concurrent event change invalidates the preview. Blanks do not erase existing data.

Normalized PR3 CSV/JSON fields: `teamNumber` (or `team_id`), `teamName`, `universityName`, `city`, `state`, `country`, `pronunciation`, `flyerOfRecord`, `category`, `rocketName`, `motorDesignation`, `staging`, `deployedPayload`, `payloadDeployment`, `activeControls`, `sradChargeAltimeter`, `liveVideo`, `launchAnnouncement`, `radios`. Category must use a configured category ID; booleans accept true/false, yes/no, y/n, 1/0. Radios are a JSON array (JSON encoded in a CSV cell) with stable id, section (rocket/booster/payload), kind (cots_gps/srad_900/video/telemetry), and optional model, txNumber, gpsType, bandGhz, bandwidthMhz, options, lvto, power, mode. Existing assignments are preserved. Missing PR3 attributes are not manufactured; an unchecked field on legacy records may simply not have been supplied.

Postflight mapping:

| CSV field | Meaning / destination |
| --- | --- |
| team_id | Existing event team number |
| flt_date | Existing flight date, YYYY-MM-DD or M/D/YYYY; matched to stored ISO date |
| tgt_alt | Category target; not copied into flight-card declaration |
| pred_alt | Flight-card declared/predicted altitude in feet |
| actual_alt | Actual altitude in feet |
| recovery_cond | Damage/recovery condition summary |
| remarks | Flight result / observations |

The pred_alt versus tgt_alt distinction is an explicit import interpretation; review the preview against the source flight card. Multiple flights on a date require reconciliation, not automatic selection. The attachment's header/preview was inspected, but its 137 rows were not imported or treated as validated competition results. This importer accepts normalized CSV/JSON, not arbitrary original PR3 XLSX layouts; the repository's older XLSX ingestion script remains a separate workflow.

## Access and operational safety

Event membership is this application's organization boundary. Platform owner accounts remain platform administrators; event administrators manage their event's staff and cannot grant global roles, change shared account identities, or revoke their own administrator membership. Team captains are scoped to their own team; pending membership is not an editing permission. Duplicate provisioning preserves the existing user ID.

Jim's two old global bootstrap grants became scoped RSO grants; one duplicate was then consolidated. The removed duplicate is recoverable from `account_membership_archive` (reason `0015 duplicate reviewer RSO grant`) or the full pre-change D1 export. No user account was deleted.

Production uses expiring, single-use email challenges, five-attempt limits, a resend cooldown and mandatory AUTH_SECRET. Email failures are reported as failures; tests use a mock provider and send no mail. Account lists require authentication and are scoped. The existing public broadcast/data-feed model is unchanged; this work does not claim that all event data is confidential.

Cross-operator state comes from the durable database, not unauthenticated cue messages. Snapshot PUTs require If-Match with the last confirmed revision and atomically reject stale bases. On conflict, the client restores current durable state, retains an unsaved browser copy and asks the operator to reapply the last action. This is conflict detection, not automatic merge. Existing API scripts that PUT whole snapshots must now read the event version and send If-Match; stale old browser tabs should be refreshed.

Development Node auth remains a local development harness; the production Worker/D1 path is the deployment and security-test target. GPS lock and operator actions record reports; they do not replace launch safety procedures.

## Rehearsal walkthrough

1. Sign in at /login. Open /salvo?event=irec-2026. A viewer can inspect; an event administrator assigns the appropriate event role for operation.
2. For a solo rehearsal choose Open Practice Copy, then Reset Practice. No practice writes reach production. Different browser practice copies do not synchronize.
3. For a coordinated rehearsal create a separate event in Events using a unique slug and the appropriate preset; add/import the rehearsal roster. Grant separate RSO, queue, pad, launch and media roles for that event.
4. Correct a category; report a nominal team; perform FFSR pass/fail and recall. Request and accept a solid salvo and an individual replacement. Check the two-stage/hybrid prep routes.
5. Return/reissue radios without moving teams. Assign explicit recovery channels, launch, dispatch rocket/booster/payload separately, return one empty, recover another, and verify only its frequencies release.
6. Keep a viewer/announcer panel open while media updates video status and RSO updates notes. Verify the updates arrive. Try simultaneous edits: the stale operator must reapply rather than overwrite.
7. Enter flight-card declaration, actual altitude, damage and coordinates. Return section radios, complete auxiliary sections, then main rocket. Confirm team counts remain one per team.
8. Test Undo/Redo and import preview in practice. Never reset or seed the live competition to perform this rehearsal.
