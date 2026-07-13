# Salvo Board & Frequency Desk — feedback response

**rockets.watch · launch operations · July 12, 2026**

Every point from the flight-safety / salvo / recovery / frequency feedback thread, quoted verbatim, with the board as it was when reviewed, what was rebuilt in response, and the questions still open. All screenshots are live captures of the running app against the `salvo-demo` event (144-team sample roster; radio hardware mirrors the real PR 3 examples from the thread). Numbered gold pins on the "now" captures match the numbered notes beneath them.

| 21 | 19 | 2 | 6 | 37 |
|---|---|---|---|---|
| feedback points | built / changed | answered in place | open questions | automated flow checks passing |

**Contents:** [1 · FFSR](#1--final-flight-safety-review) · [2 · On-deck salvo & pads](#2--on-deck-salvo--the-pads) · [3 · Launched & recovery](#3--launched--recovery) · [4 · Colorblind readability](#4--summary-screen--colorblind-readability) · [5 · Frequency allocation](#5--frequency-allocation--the-new-desk) · [6 · The result](#6--the-result) · [7 · Open questions](#7--open-questions) · [8 · Appendix](#8--appendix--what-changed-under-the-hood)

---

## 1 · Final Flight Safety Review

The four FFSR columns were rebuilt end-to-end: a hunt-list of teams not yet heard from, a one-row first-come-first-served waiting line with out-of-order recall, pass/**fail** reviews at six tables, and a separate prep-area path for two-stage and hybrid teams.

### F1 — The first column is now a hunt list: "who haven't we heard from?" ✅

> "Not sure what the registered column is for? My thought was to simply have a list of teams that hadn't yet reported for FFSR. How many are there still? If we are getting towards the end of things and there are four teams we haven't heard from, and we know who they are, we can go looking. I'm not sure what the notes (like initial check in) mean in this column?"

<table><tr><th>Before</th><th>Now</th></tr><tr valign="top">
<td><img src="img/before-col-1-registered.png" width="330" alt="Old registered column with pipeline-step notes"></td>
<td><img src="img/crop-col-1.png" width="330" alt="New Not Yet Reported column: one-row cards with report buttons"></td>
</tr></table>

**①** Renamed **"Not Yet Reported"** — the header and summary tile carry the live count ("73 still to hear from — go find them"). The old pipeline-step notes ("Initial Check-in", "not checked in") are gone.
**②** One row per team: number, name, one status chip, one button. The whole field fits on a wall monitor. <sub>([full-length capture](img/annot-col-1.png))</sub>

### F2 — The hunt list shows who still owes the initial safety check ✅

> "Actually, there is something else that could go here, and that is whether a team has passed their initial flight safety check or not. Not all will complete this at the convention center."

**②** (same capture above) Each not-yet-reported team carries **SAFETY ✓** (initial flight safety check passed) or **SAFETY DUE** — sourced from the initial-safety gate stamp in the ops pipeline, so teams who did it away from the convention center still show correctly once recorded.

### F3 — Ch 1 / "Radio" / T# are gone; cards are one row; the wait time stays ✅

> "For FFSR Ready, I think you could leave off Ch 1 and 'Radio' as these would just be part of the procedure. What is T#? I like the waiting time indication. It might theoretically be possible for as many as 25 teams (?) to be waiting for a review… I think it would be good to get the rows of information for each team down to a minimum — ideally 1 row."

<table><tr><th>Before</th><th>Now</th></tr><tr valign="top">
<td><img src="img/before-col-2-ffsr-ready.png" width="330" alt="Old FFSR Ready column with CH 1 pills, RADIO chips and T# inputs"></td>
<td><img src="img/annot-col-2.png" width="330" alt="New FFSR Waiting column: one-row cards with queue position, wait time and START"></td>
</tr></table>

Before: three rows per team — CH 1 pill, RADIO ✓ chip / ISSUE RADIO button, and a mystery "T#" input (it was the review-table number — now assigned automatically).

**①** **One row per team**: line position, wait time, START. Radio issue still happens at report-in behind the scenes (it's procedure, so it's off the card), and channel plans no longer clutter the column.
**②** START seats the team at the **next free table automatically** — the "T#" input is gone. A 25-deep line now fits in one screen.
**③** The two-stage & hybrid **prep-area** sub-list (detailed in F7).
**④** The **"Sent back — recall when ready"** sub-list for failed reviews (detailed in F5).

### F4 — First-come-first-served, with out-of-order starts ✅

> "This column should be first-come, first-served, but I like the idea of being able to select a team to start their review 'out of order'."

The waiting line is now sorted by **report-in time** (not team number), with the line position printed on each row. Every row keeps its own START button, so a reviewer can jump anyone — the default order carries the policy, the buttons carry the flexibility.

### F5 — Reviews are pass/FAIL; a fail leaves the FFSR area and can be recalled ✅

> "The number of teams in review will be much fewer. I don't know how many tables we had. 6? … I would suggest making this pass/fail rather than hold. It seems like if a team doesn't pass the review, they need to leave the FFSR area and not hold somehow. That's why I like being able to take them back 'out of order' if a reviewer wants to do that. It might be applicable if a team had a relatively quick thing to fix, and didn't rate going back to the end of the line."

<table><tr><th>Before</th><th>Now</th></tr><tr valign="top">
<td><img src="img/before-col-3-ffsr-in-review.png" width="330" alt="Old in-review column with PASS and HOLD"></td>
<td><img src="img/annot-col-3.png" width="330" alt="New in-review column with table chips, PASS and FAIL"></td>
</tr></table>

Before: PASS → QUEUE or **HOLD** — a held team just sat in the column, blocking a table.

**①** Table capacity is explicit: the column header reads "**4 of 6 tables in use**" and START pulls from the free-table pool.
**②** **PASS / FAIL** — no hold. A FAIL records the finding and the team leaves the FFSR area into a "Sent back — recall when ready" list (F3 capture, pin ④), where **RECALL → REVIEW** takes them straight back to a table, skipping the line.
**③** A recalled team shows a **RE-REVIEW** chip with the original finding, so the reviewer knows what to re-check.

### F6 — No more mystery arrows or Ch 2 — the column is simply the launch queue ✅

> "Continuing with FFSR. For FFSR Complete, I'm not sure what the up/down arrows are for? Again, I don't think Ch 2 would need to be on here."

<table><tr><th>Before</th><th>Now</th></tr><tr valign="top">
<td><img src="img/before-col-4-ffsr-complete.png" width="330" alt="Old FFSR Complete with up/down arrows and CH 2 pills"></td>
<td><img src="img/after-col-4-ffsr-complete-queue.png" width="330" alt="New FFSR Complete · Queue column: clean one-row queue"></td>
</tr></table>

Renamed **"FFSR Complete · Queue"**: a clean, one-row, first-come-first-served feed. The arrows are gone because ordering decisions moved to where they belong — the queue manager picks anyone from this list when hand-building the salvo (S1). Channels are procedure, so no CH 2.

### F7 — Two-stage & hybrid teams take the prep-area path, never the Complete column ✅

> "The process will need to accommodate the two-stage and hybrid teams, and the process is different. For two-stage… a team reports to FFSR and lets them know that they are ready to begin their final preparations. FFSR would contact the pad manager to verify that the team can go to the prep area, and most of the time, they would go there and then do their FFSR there… After the review is Complete, they should not show up in the Complete column though. Maybe they go directly to the on-deck and then a pad assignment?"

> "For hybrids, the process is also different, and I know less about it. It might be possible to treat this just like the two-stage process, with teams going to the prep area shown as Ready, and teams that complete their safety review showing as on-deck?"

Built exactly as suggested, for both classes:

1. **Report** — a two-stage/hybrid team reports like everyone else, but lands in its own "Two-stage & hybrid · prep area" sub-list of the Waiting column (F3 capture, pin ③).
2. **PAD MGR OK → PREP** — records that FFSR checked with the pad manager; the card flips to **AT PREP AREA**.
3. **START REVIEW @ PREP** — the review happens at the prep area (no table consumed; the in-review card shows a PREP AREA chip instead of a table number).
4. **PASS → ON DECK** — the team goes **straight to the on-deck column** awaiting its pad slot. It never appears in FFSR Complete · Queue.

> [!NOTE]
> **Open question:** hybrids currently mirror the two-stage flow exactly, per "it might be possible to treat this just like the two-stage process." If the hybrid procedure diverges (fill sequencing, separate prep bays), the flow is one flag away from splitting.

---

## 2 · On-deck salvo & the pads

The board no longer builds the salvo for you. The queue manager slots each team by hand, the pad manager accepts the salvo before anyone travels, both sides verify the racked pads — and everything that isn't a clean launch has an explicit move.

### S1 — The on-deck salvo is hand-built — the board never auto-fills it ✅

> "I don't think it will be practical for the on-deck salvo to be built automatically. I think the queue manager will want more control over who goes where."

<table><tr><th>Before</th><th>Now</th></tr><tr valign="top">
<td><img src="img/before-col-5-on-deck-salvo.png" width="380" alt="Old on-deck column auto-built from pad availability"></td>
<td><img src="img/crop-col-5.png" width="380" alt="New hand-built on-deck salvo with slot pickers and the accept banner"></td>
</tr></table>

Before: the column derived itself — every open pad automatically pulled the next queued team of its class. No human in the loop, and a frequency input on every card.

**①** The salvo banner: **SALVO 4 — ACCEPTED**, with the build → accept → verify handshake (S3).
**②** Every open pad is an empty slot with a **"＋ slot a team…"** picker listing the queue (in order, but selectable in any order) — the queue manager decides who goes where, pad by pad.
**③** ↩ takes a team off a slot; ↩ QUEUE drops it off the deck entirely. Nothing moves unless a person moves it. <sub>([full-length capture](img/annot-col-5.png))</sub>

### S2 — No frequencies on the salvo board; the freq desk gets its own console ✅

> "I'm also going to suggest that assigned frequencies not be shown. Keep in mind that some teams will have three rocket sections and therefore three COTS assigned frequencies. Further… a team could have up to two additional SRAD frequencies per rocket section. There is no point trying to capture that on this screen."

> "What the frequency guys need to see is who is on deck (in solids, two-stage and hybrid) so they can assign frequencies."

Every frequency input and MHz chip was removed from the salvo board's on-deck, pads and launched cards. In their place: the **Frequency Desk** (`/freq`, section 5), whose left rail is exactly the list the frequency crew needs — the on-deck salvo and the launched/in-field teams, each with its **sections** and **COTS GPS type** pre-populated from PR 3. The salvo board keeps only the accountability view at recovery time (surrender chips, R3).

### S3 — The Discord photo handoff is now an explicit build → accept → verify handshake ✅

> "One thing that happened this year is that Jason was sending the pad lineup to David over Discord. How would this process happen with this database? What I mean is, at some point, Mohi would build an on-deck salvo based on his understanding of the pad status. But at some point, Jason would have to 'accept' the on-deck salvo before they travel. Then, Jason and David would have to agree that what is shown as being on the pads is indeed accurate."

The salvo now carries a three-state lifecycle, stamped with time and role, shown in the banner above the deck:

1. **BUILDING** — the queue manager slots teams. "Any change to the deck resets acceptance."
2. **ACCEPTED** — the pad manager presses **PAD MGR: ACCEPT SALVO**; the banner records who and when, and the SEND TO PAD buttons arm. Sending an unaccepted salvo is still possible (field reality) but the button says so: "SEND (unaccepted)".
3. **PADS VERIFIED** — once racked, **PADS MATCH ✓** records that queue + pad managers agree the physical pads match the board. The next change to the deck automatically opens **salvo N+1**.

Everyone sees the same live board — the lineup no longer travels by photo.

### S4 — A launch just opens the pad — "Clear Pad" is gone ✅

> "Not sure Launch versus Clear Pad? I would think if the rocket launches, the pad just opens and that's it."

Correct — pressing **LAUNCH** now records the flight and the pad returns to **open** in the same action, immediately available as a slot for the next salvo build. The separate CLEAR PAD button (and the pad's "launched" limbo state on the board) no longer exist.

### S5 — Poker chips, not hard wiring: every non-launch outcome has a move ✅

> "The problem is what happens when the rocket doesn't launch… we might have: Rocket goes to the pads, but team has to stand down. Rocket stays in the pad area for the next salvo, returns to queue and is on deck, or scrubs and goes somewhere else in the process. Rocket Catos on the pad. Show Launched and then pad out of service. Igniter needs to be checked or replaced. Rocket stays on the pad. I initially envisioned this process (per my drawing) as magnetic poker chips on a whiteboard. You can deal with exceptions just by moving the team from one location to another. Doing it electronically is tougher."

<table><tr><th>Before</th><th>Now</th></tr><tr valign="top">
<td><img src="img/before-col-6-salvo-on-the-pads.png" width="380" alt="Old pads column with only LAUNCH / SCRUB / CLEAR PAD"></td>
<td><img src="img/crop-col-6.png" width="380" alt="New pads column with stand-down, requeue, CATO, note and scrub-out moves"></td>
</tr></table>

Before: only LAUNCH, SCRUB, and CLEAR PAD — one path per pad.

**①** Each loaded pad offers the full move set: **LAUNCH** · **STAND DOWN** (stays racked, holds the pad for the next salvo) · **↩ QUEUE** (returns to the launch queue, re-slottable on deck) · **CATO** (flight recorded, pad out of service) · **NOTE**.
**②** A stood-down rocket shows **STOOD DOWN — HOLDS PAD** with its reason, and offers READY AGAIN / ↩ QUEUE / SCRUB OUT.
**③** **SCRUB OUT** = "goes somewhere else in the process": the team leaves the pad area into the FFSR "sent back" list, where it waits for an out-of-order recall after rework.
**④** Igniter check/replace needs no state at all — the rocket simply stays on the pad; the NOTE button ("igniter no-fire") keeps everyone informed. C3 in this capture shows the CATO aftermath: ✕ out of service with the reason on hover. <sub>([full-length capture](img/annot-col-6.png))</sub>

> [!NOTE]
> **On "doing it electronically is tougher":** the escape hatch remains — every one of these moves is also available from the PADS / QUEUE / OPS tabs, so an unforeseen situation can always be resolved by moving the team manually, whiteboard-style. The named buttons just make the common exceptions one press.

---

## 3 · Launched & recovery

Launch starts no clock. The launched column now separates teams waiting in the pits from crews out searching, tracks empty-handed searches without releasing frequencies, and recovers multi-section rockets piece by piece.

### R1 — Waiting in the pits vs out on recovery — and no countdown starts at launch ✅

> "After launch, a team reports to Recovery. They could be allowed to recover immediately or they might have to wait. My hope is that teams that have to wait will have their radios, and they can sit in the pits until they are called to go out… the list of teams that have launched but have not recovered could be pretty long."

> "One consequence of the above is that moving into the launched column shouldn't start a clock (which would be 3 hours and not 45 minutes by the way). Maybe this section needs to be changed to indicate teams that are waiting versus those actually out on recovery?"

<table><tr><th>Before</th><th>Now</th></tr><tr valign="top">
<td><img src="img/before-col-7-launched.png" width="330" alt="Old launched column with 45-minute countdown clocks"></td>
<td><img src="img/annot-col-7.png" width="330" alt="New launched column split into waiting in the pits and out on recovery"></td>
</tr></table>

Before: every launch started a 45-minute countdown ("45-MIN ELAPSED", "7m LEFT") — wrong duration, wrong concept.

**①** Two sub-lists: **"Waiting in the pits · radios on"** and **"Out on recovery."** No countdown anywhere — cards show "launched 34m ago" / "out 18m" as plain facts. (The ops data still records the post-flight window, now correctly 3 hours, for anyone who needs the deadline.)
**②** **DISPATCH** is the Recovery desk calling the team out of the pits — that's the moment "waiting" becomes "out," and the recovery-net channel selector rides on the waiting card.
**③** The out-on-recovery cards carry the per-section check-offs (R2); the summary tile reads "3 waiting · 3 out," so a long launched-but-not-recovered list (the launch-launch-launch-recover morning model) stays legible at a glance.

### R2 — Empty-handed searches keep their frequencies; sections recovered piece by piece ✅

> "The other off-cycle situation is what to do about teams that haven't found their rocket? They may return from an initial search without their rocket, but they keep their frequencies because their radios are still presumably transmitting. Then there are the separate sections of the rocket. In theory, each piece needs to be recovered and have its frequencies surrendered. Do we track the sections separately? We also have to manage the radios for teams recovering on multiple days."

Yes — sections are now tracked separately, and nothing releases a frequency until its section is in hand:

- **BACK EMPTY** — the crew returns without the rocket: the team goes back to "waiting in the pits" with a **"1× SEARCHED — NOT FOUND"** chip, and every frequency stays assigned (the radios are still transmitting).
- **Sections** — a rocket's sections (rocket / booster / deployable payload, from its PR 3 radio inventory) appear as individual check-off chips on the out-on-recovery card ("Booster ✓" done, "ROCKET ✓" still owed in the R1 capture). The team only resolves when every section is accounted for.
- **NOT FOUND** — gives up for now: the team moves to Recovered with a **NOT RECOVERED · FREQS HOT** chip; its slots stay occupied on the freq desk, and **SEARCH AGAIN** sends a crew back out — today or another day.
- **Radios across days** — the radio stays checked out until RADIO IN; the summary tile counts radios still to collect, and completed teams that never returned one carry a "!" marker (section 4).

### R3 — Recovered = surrender each section's frequencies, turn in the radio ✅

<img src="img/annot-col-8.png" width="330" alt="Recovered column with per-section frequency surrender chips">

**①** Each assigned transmitter shows as a per-section chip ("Rocket SWIFT-HOP", "Rocket 902.6"); **SURRENDER FREQS** releases them, and the freq desk instantly shows those slots as available again.
**②** A not-recovered bird keeps everything hot — chips stay live, **SEARCH AGAIN** re-dispatches, and only the physical radio can come back in.

---

## 4 · Summary screen & colorblind readability

### C1 — Every stage now carries a glyph, a count, or a word — never just a hue ✅

> "I like the summary screen, so I'm looking forward to seeing it when some of the other simplifications are completed. One thing to keep in mind is that I'm colorblind, so color coding the teams won't help!"

**Before** — the full-field roster encoded a team's stage purely in the dot's color:

![Old full-field roster: stage encoded by color alone](img/before-roster.png)

**Now** — every dot carries a **stage glyph** after the team number — W waiting, R in review, Q queue, D on deck, P on pad, L launched, V recovered, ✓ complete — and the legend shows the glyphs in their boxes:

![New roster: every dot carries a stage glyph next to the team number](img/after-roster.png)

The palette itself switched to Okabe–Ito colorblind-safe hues as a second layer, but no meaning depends on it. The "radio not returned" marker in the done column is a literal **!** (was: red). Summary tiles carry their meaning in words — "2 sent back for fixes", "4 of 6 tables in use", "salvo 4 · accepted", "3 waiting · 3 out", "4 radios to collect":

![New summary tiles with textual state](img/after-summary.png)

---

## 5 · Frequency allocation — the new desk

> "If you would like to take a shot at a frequency allocation screen, I think it would be feasible."

Built: a dedicated console at `/freq` (also a FREQ tab in Launch Ops), pre-populated from PR 3. 70cm is deliberately absent — that plan is finished offline before the event, exactly as described.

### Q1 — Kevin's banner, live: FW A/B pairs, AIM & Fluctus reserved columns, Swifts hop ✅

> "For 33cm, the setup we used is captured in the attachment… A key feature of this is how Kevin Small set up the allocations for the FW/AIM/Fluctus altimeters. The AIM and Fluctus frequencies (in orange and green) were set up in spots where their default frequencies overlapped with the FW units. They were assigned such that the number of slots for AIM and Fluctus were in rough proportion to the number of those altimeters that we expected to see (from the PR 2 data)… Note that the FW's have A & B timing, so two of them can go with a given frequency. We set up the Swifts so that they hopped within the COTS band."

**The 2025 wall banner (reference):**

![Photo of the physical 33cm allocation banner](img/ref-33cm-banner.png)

**Now — live in the app:**

![Live COTS slot grid with FW A/B, AIM, Fluctus and Swift hop pool](img/annot-freq-cots.png)

**①** One column per COTS frequency. FW columns carry **A + B timing slots** — two teams per frequency, exactly like the banner.
**②** **AIM** and **Fluctus** columns are reserved where their defaults overlap the FW grid, in rough PR 2 proportion (banner colors kept, with text labels on every cell so color isn't load-bearing).
**③** **Swift hop pool** — Swifts take no fixed slot; the pool lists who's hopping.

> [!NOTE]
> **Open question:** the channel spacing and the AIM/Fluctus positions are currently a modeled default (0.6 MHz grid, 913–925). The grid is one data structure — load Kevin's exact 2026 channel map and it will render that instead.

### Q2 — Teams left, frequencies right — click to assign, surrender returns the slot ✅

> "If there was a screen for assigning these, it might include the teams in the on-deck and launched groups on the left, and the list of frequencies on the right. For the teams, it might include the number of sections they need allocations for (rocket, booster, deployable payload) and which type of unit they have designated as their COTS GPS. The numbers of sections, and the types of GPS units, could come from PR 3, and it would be possible to pre-populate the database with this information. Then, you might imagine dragging and dropping the frequencies to each team, and then when a team surrenders their frequencies, they appear back on the list of available frequencies on the right."

![Frequency desk: on-deck and in-field teams on the left, COTS grid and SRAD line on the right](img/annot-freq-page.png)

**①** Left rail: **ON DECK — assign before travel** then **IN THE FIELD — freqs still hot**. Every team row shows its sections and COTS GPS type as chips (ROCK · FW, BOOS · FW, PAYL · SWIFT…), pre-populated from PR 3.
**②** Assignment is **click-click** rather than drag-and-drop — click the team's tracker chip, compatible open slots light up, click one. (Chosen over dragging deliberately: it works with gloves, on tablets, and across a scrolling grid; same interaction count.) Clicking a held slot releases it, and a surrendered section's slots return to the open pool automatically.

### Q3 — The SRAD band is a number line — overlaps allowed and visible ✅

> "The 33cm SRAD range will be more difficult. Again, it should be possible to pre-populate the radio information… transmitter number and the bandwidth. The SRAD portion of the banner is really just a number line. If a range was shown (902 to 909 MHz is what we used), then you might insert a center frequency for a given transmitter and it shows up on the number line such that you can shoehorn it in among all of the other transmitters. The range would need to allow overlaps and would probably need to extend to 912 MHz (to allow hopping radios that need 10 MHz of bandwidth). That is, we need to slightly change the COTS/SRAD/Pit ranges."

![SRAD number line 902–912 MHz with placed transmitter spans and overlap hatching](img/annot-freq-srad.png)

**①** The band runs **902–912 MHz** — extended past 909 exactly so a 10 MHz hopper fits (the wide span here is one, centered at 907). Pit channels moved above the SRAD edge (912.1 / 912.3 / 912.5) per "slightly change the COTS/SRAD/Pit ranges."
**②** Each transmitter renders as a span: **center ± bandwidth/2**, labeled with team number and center. Overlaps are **allowed** — they hatch orange instead of blocking, so the desk sees exactly what's stacked where.
**③** Below the line, every SRAD transmitter of the on-deck/in-field teams is listed with its PR 3 data (TX number, bandwidth, section) and a center-frequency box — type a number, the span appears.

### Q4 — The high-band worksheet generates itself from the on-deck salvo ✅

> "For the 1.2–5.8GHz stuff, the idea was to generate a list of the teams that were in a salvo (the on-deck team) that would look something like the attachment… The guys had trouble doing this in the field because of the computer manipulation required (to cut/paste the teams to build a salvo, plus not knowing who was actually in the on-deck salvo). Once the list is generated, then it's a matter of inspecting it to see where the conflicts are in each frequency range."

> "But, it would also be possible with the database to generate a similar list of the teams in the field for reference, even if you couldn't completely avoid interferences with them… we would have noted conflicts in 3.3GHz in Salvo 1 and conflicts in 5.8GHz for both salvos… But we didn't have the tools to do it at the time."

**The manual worksheet (reference)** — 2025: cut/paste teams into a spreadsheet per salvo, then inspect by hand:

![Hand-built spreadsheet of salvo teams and their high-band radios](img/ref-highband-salvos.png)

**Now — generated live:**

![Auto-generated high-band table with per-band conflict highlighting](img/annot-freq-highband.png)

**①** Same columns as the worksheet — band marks (1.2 / 2.4 / 3.3 / 5.2 / 5.8), LV/T/O, section, radio, BW, power, mode, programming options — but the rows **are** the current on-deck salvo, automatically. No cut/paste, and no guessing who's actually on deck: it reads the same board the queue manager builds.
**②** Bands shared by two or more on-deck teams flag **⚠** on the column and highlight the cells — the "call the 5.8 teams over and negotiate" list writes itself. Below, a collapsible **"In the field — reference"** table lists launched/not-recovered teams: can't deconflict them all, but now you can see them.

### Q5 — 70cm stays offline, by design ☑️

> "First, no need to do anything in 70cm. That process just needs to be done off-line in advance."

Agreed — the desk's header note says exactly that ("70cm is coordinated offline before the event"), so nobody goes looking for a 70cm view that shouldn't exist.

---

## 6 · The result

**The salvo board** — nine stages, hand-built salvo 4 accepted, 144 teams on one wall monitor:

![The full rebuilt salvo board](img/after-page.png)

**The frequency desk** — COTS slot banner, SRAD number line, high-band deconfliction, all fed live by the salvo board:

![The full frequency desk](img/after-freq-page.png)

---

## 7 · Open questions

| Question | What the build assumes today |
|---|---|
| How many FFSR tables? ("I don't know how many tables we had. 6?") | Six — a single constant (`FFSR_TABLE_COUNT`), trivial to change. |
| Do hybrids really mirror the two-stage prep-area flow? | Yes for now, per "it might be possible to treat this just like the two-stage process." Splitting the flows later is straightforward. |
| Exact 2026 COTS channel map (FW spacing, AIM/Fluctus positions, Swift policy)? | A modeled default (913–925 MHz, 0.6 MHz grid, 4 AIM + 3 Fluctus columns). Need Kevin's real map to load as the plan. |
| Should a stood-down rocket keep its pad by default? | Yes — STAND DOWN holds the pad; ↩ QUEUE is the explicit alternative. Say the word if the default should flip. |
| Salvo numbering: when does N become N+1? | The first deck change after PADS VERIFIED opens the next salvo automatically. |
| Multi-day radio fleet management (50 student radios)? | Per-team issue/return timestamps + a "radios to collect" count and "!" markers. If you want a fleet view (radio serial ↔ team ledger), that's a natural next screen. |

---

## 8 · Appendix — what changed under the hood

- **FFSR flow** — pass/fail with findings, sent-back recall, auto table assignment, prep-area path: `src/eventData/salvo.ts`, `salvoService.ts`, `src/routes/input/SalvoTab.tsx`.
- **Hand-built salvo + accept/verify handshake** — new `salvoPlan` state persisted with the event (dev SQLite + production D1): `types.ts`, `server/db.mjs`, `worker/db.ts`.
- **Recovery** — launch creates the flight with no clock (`recoveryStatus: pending`); dispatch / back-empty / per-section stamps on the flight; the post-flight window constant is now 180 minutes: `opsService.ts`, `seeds.ts`.
- **Frequency desk** — PR 3 radio inventory on each rocket (`Rocket.radios`: sections, COTS GPS type, SRAD TX + bandwidth, high-band radios with power/mode/options); pure plan model + assignment service + UI: `frequencyPlan.ts`, `freqService.ts`, `src/routes/input/FreqTab.tsx`, `/freq` route.
- **Verification** — 37 automated end-to-end checks driving the real UI (report → fail → recall → slot → accept → launch → dispatch → recover → surrender → freq assignment): `scripts/verify-salvo-flows.mjs`. All passing; `tsc` clean for app + worker.
- **Demo** — `node scripts/seed-salvo-demo.mjs` rebuilds this exact tableau on a local dev server (event `salvo-demo`; never touches irec-2026). Radio hardware in the demo mirrors the PR 3 examples from the thread: AKK KC04, Walksnail Avatar GT, DMKR 3.3 GHz 10 W, TBS Unify Pro, Lambda 80C LoRa, DJI O4, Featherweight / Swift / AIM / Fluctus trackers, and a 10 MHz SRAD hopper.

---

<sub>rockets.watch · feedback-response build · generated July 12, 2026 · screenshots are live captures from the running app seeded with `salvo-demo` · quotes reproduced verbatim from the feedback thread. A styled HTML version of this report lives at [`report.html`](report.html) (download/open locally — GitHub doesn't render raw HTML).</sub>
