# Verification standard

Every listed character carries one of four badges. Badges describe **United States copyright in the character as first published**. They do not cover trademarks, later versions, translations or individual images. The rules below are applied automatically by `pipeline/screen/` and are the only way a badge changes.

Terms used below:

- **First appearance (FA):** the earliest issue in which the character appears, per the linked sources.
- **Cutoff year:** `current year − 96`. A US work published in or before the cutoff year has passed its maximum copyright term. In 2026 the cutoff is 1930; it moves forward every 1 January.
- **Renewal window:** a US work published in year _Y_ between 1931 and 1963 needed a renewal registration during year _Y_ + 27 or _Y_ + 28. Without one it entered the public domain.

## The badges

| Badge                | Icon                                   | Meaning in one line                                                                  |
| -------------------- | -------------------------------------- | ------------------------------------------------------------------------------------ |
| **Verified Public**  | green circle with a check              | Copyright in the first appearance has expired by term.                               |
| **Probably Public**  | blue circle with a check               | Copyright was not renewed, according to renewal records that cover this publication. |
| **Maybe Public**     | yellow circle with a dash              | Likely unrenewed, but the records or dates leave a real gap.                         |
| **It's Complicated** | orange circle with an exclamation mark | The facts point in more than one direction. Read the details.                        |

When several rules match, the **most cautious badge wins**: It's Complicated > Maybe > Probably > Verified. Characters whose FA renewal was found are kept in the database as **Not public**, are never badged, and are not listed.

### Verified Public

All of:

1. The FA is a US publication with a publication year ≤ the cutoff year.
2. At least one bibliographic source gives that year, and no source gives a year after the cutoff.
3. No It's Complicated trigger applies.

### Probably Public

All of:

1. The FA is a US publication from 1931–1963.
2. Renewal coverage for the FA's renewal window is **complete**, or, for an FA published 1931–1949, Penn's periodical renewal inventory (see below) clears it: the indexed renewal sources cover both renewal years for periodicals and for contributions to periodicals.
3. No renewal matches the FA issue, its series in the FA year, or the FA story. Matching uses the series title, publisher, issue number and date, with fuzzy matching for title variants; any candidate above the review threshold counts as a match.
4. Every source puts the publication date inside one decade's renewal logic, so no date conflict moves the renewal window.
5. No It's Complicated trigger applies.

#### Penn's periodical renewal inventory

The University of Pennsylvania's _First copyright renewals for periodicals_ (CC0) aims to list every periodical with an issue or contribution renewed in 1958–1977, which covers the renewal windows of issues published 1931–1949 completely. (1950 issues are excluded because their window reaches into 1978.) For an FA in that range, the inventory clears the FA when it **lists the series' renewed issues and the FA issue is not among them**, **reports no issue renewals for the series**, or **does not list the series at all**, and in each case records no contribution renewals. This yields Probably Public with the rule `probably.serial-inventory`. The series is matched by the GCD link Penn gives, never by title alone.

### Maybe Public

The FA is a US publication from 1931–1963, no exact renewal match was found, and at least one of these is true:

- renewal coverage for the window is incomplete (for example, renewals filed 1978 or later that are not machine-readable);
- a fuzzy renewal candidate sits below the match threshold but above the noise floor;
- sources disagree on the publication year;
- the FA comes from a reprint, annual or giveaway whose registration practice is unclear;
- the periodical inventory shows renewed contributions (individual stories) in the series, and the FA story was not checked;
- the series has renewed issues in the inventory, but the FA issue could not be matched against its list.

### It's Complicated

Any of:

- **Name collision:** a later character with the same name is owned by an active rights holder (detected through Wikidata ownership and later-media signals; e.g. Lev Gleason's Daredevil, 1940, vs. Marvel's Daredevil, 1964).
- **Active revival:** the character was revived in a post-1963 publication whose publisher is an active rights holder, so later versions and trademarks probably exist.
- **Defining traits came later:** sources show that well-known traits (name, costume, powers) first appeared after the FA, in a renewed or later work.
- **Non-comic origin:** the character originated in a newspaper strip, pulp, radio or film property with separate rights.
- **Conflicting records:** sources disagree on the FA issue or the publisher.
- **Renewed debut, free later appearances:** the FA issue was renewed (so it stays protected for 95 years from publication), but issue-level records show later appearances that were not renewed. Elements first published in those later issues may be free; the debut is not. Example: the Black Terror, whose debut in Exciting Comics #9 (May 1941) was renewed in 1968 (R449263).
- **Foreign origin:** the FA is not a US publication. Outside the first wave, but flagged if encountered.

### Not public (not listed)

- A renewal matching the FA issue, series-year or story was found, or the periodical inventory lists the FA issue as renewed, and no later appearance is known to be unrenewed.
- The FA is after 1963, which is outside the automated rules.

## What every badge shows

Hovering over or tapping the badge, and the character page, show:

- the rule that decided it, in plain words;
- the key inputs: FA issue and date, the renewal window searched, and the coverage status;
- the date the screen last ran.

A link points to this standard. Badges never say "cleared", "safe" or "legal", and a single line on the standard's public page says this is not legal advice.

## Changing the standard

Rule changes go through a PR that updates this file, `pipeline/screen/` and its tests together, and they need the owner's merge. Rerunning the pipeline applies the change to every character at once.
