# Junction 2027 Fielddesk

Fielddesk is the staff tool for running Junction 2027 on the ground. Organizers import the participant roster, print batches of QR ID cards, and set up collection activities such as lunch or kit pickup. At check-in and pickup points, staff scan a participant's card to link it to their registration, record venue entry, and record each pickup, so nobody collects twice and ineligible registrations are turned away with a clear reason.

Each card encodes an eight-character ID in a version 1 QR code. The same ID is printed on the card, so manual entry works whenever a camera cannot be used.

## Local development

Use Node 24 or newer.

```sh
pnpm install
pnpm dev
```

Then open http://localhost:3027. On first start, local organizer and volunteer access codes are generated in `.data/access.json`, and development data persists in SQLite under `.data`. Neither is committed to Git. To use your own codes locally, set `ORGANIZER_CODE` and `VOLUNTEER_CODE` in the environment before starting (see `.env.example`).

## Tests

```sh
pnpm test
# or
npm test
```

The suite uses Node's built-in test runner with no extra dependencies. Each test file spawns the real server on a random local port with a throwaway data directory, exercises the HTTP API the way the staff screens do, and cleans up after itself. It covers login rate limiting and hosted config checks, workspace deletion gating, roster import (shared emails, skipped rows, safe reimport), card assignment and voiding, pickup eligibility, walk-ins, volunteer data limits, CSV export safety, and the audit trail.

## Event setup

Sign in as an organizer and work through these steps before the event. If you run more than one event, create a separate workspace for each under Workspaces and pick the right one in each browser tab.

### 1. Import the roster

Under Participants, select the registration CSV and check the column mapping in the preview, especially when the file repeats headers such as Name and Email. The preview shows how the import will land before you commit: how many people are new, updated, becoming ineligible, missing from the file, or skipped, with a reason for every skipped row.

- Map a Participant ID column if your registration export has one. The Participant ID is the stable identity for a person, so team members who share one email address all import as separate participants. Without it, the email address identifies a participant, and a shared email can only hold one record.
- Map Track if participants belong to tracks (for example AI or Web). Track is used for track-restricted activities and appears in the export.
- Map Registration status so only approved, accepted, confirmed, or selected registrations are eligible. Everyone else can be looked up but cannot be assigned a card or collect anything.
- Reimporting is safe. Columns you leave unmapped keep their existing values, so a thinner export never blanks a team, track, or approval. People keep their linked card and entry record across reimports. If the new file is the complete roster, tick "mark missing" so approved people who no longer appear become ineligible; the preview counts them first so there are no surprises.

Walk-ins who never registered can be added by hand under Participants, with or without an email address, and any participant's details can be edited there. Adding a second person with an email or Participant ID that already exists is rejected.

### 2. Print ID cards

Under ID cards, generate batches of up to 400 cards and download the print PDF. Print on A4 at 100% scale (no "fit to page"), then cut along the guides. Badge sheets carry the Junction 2027 badge design; QR-only sheets show the human-readable ID under each code plus the batch reference and date. Cards are printed unassigned: any card from any batch can go to any participant, and the batch list shows how many cards are assigned or voided so you can tell when to print more. Reprinting a batch produces the same card IDs, so only reprint to replace damaged sheets, never to make extra copies.

### 3. Set up activities

Under Activities, create one entry per collection opportunity, such as Saturday lunch or the swag kit. Each activity has an eligibility rule:

- Everyone: any approved participant with a linked card.
- Entered only: only participants recorded as entered at the venue.
- One track: only participants in the named track.

Activities can be closed when collection ends (a closed activity refuses pickups) and reopened if needed. Deleting an activity also deletes its pickup history, so prefer closing unless it was created by mistake.

### 4. Run scanning

Volunteers and organizers sign in with their staff code and go straight to scanning. There is no per-device setup: every action is recorded in the audit trail with its timestamp and the role that did it.

Scanning has two modes:

- Assign mode links a blank card to an approved participant. Scan or type the card ID, search for the participant (by name, email, team, track, or Participant ID), and confirm. Tick entry at the same time if the participant is walking in.
- Pickup mode records collection for the selected activity. Scan the card and confirm; the screen shows who the card belongs to and whether they already collected, are ineligible, or hold a void card.

A camera needs HTTPS or localhost plus browser permission. Manual entry of the printed eight characters always works as a fallback.

### 5. Fix mistakes

Organizers can undo an entry or a pickup, unassign a card so it can go to someone else, and void a card that is lost or damaged. A void card scans as VOID and can never be assigned or used for pickup, so void the lost card and issue a fresh one rather than reusing its ID. Every one of these actions asks for confirmation and is written to the audit trail.

### 6. Audit and export

Under Audit, organizers can review what was done, by which role, and when (each entry carries a timestamp, role, action type, and details): imports, walk-in adds and edits, assignments, entries, pickups, undos, voids, activity changes, batch creation, and workspace creation or deletion. Filter by action type to trace a single card or participant problem.

The roster export (CSV) includes the original registration columns plus track, QR linkage, entry, and one column pair per activity. Cells that could be read as spreadsheet formulas are escaped, so the file is safe to open in Excel or Sheets.

## Hosting

The Vercel project serves the static frontend and a Node API backed by Firestore. Configure these environment variables in production:

| Variable | Required | Purpose |
| --- | --- | --- |
| `ORGANIZER_CODE` | Yes | Staff code for organizers. At least 8 characters, different from the volunteer code. |
| `VOLUNTEER_CODE` | Yes | Staff code for volunteers. At least 8 characters, different from the organizer code. |
| `DELETION_CODE` | For deletion | Extra code an organizer must enter to delete a workspace. If unset, workspace deletion is disabled. |
| `FIREBASE_PROJECT_ID` | Yes | Firestore project that stores the event data. |
| `GCP_AUDIENCE` | Yes | Google workload identity provider resource audience used to reach Firestore from Vercel. |
| `LOGIN_RATE_LIMIT` | No | Failed logins allowed per IP per 5 minutes before a 429 response. Default 20. |
| `DELETION_RATE_LIMIT` | No | Failed deletion attempts allowed per IP per 15 minutes. Default 5. |

Hosted deployments refuse to log anyone in if the staff codes are missing, shorter than 8 characters, or identical; the login screen reports a configuration error and `GET /api/health` reports the same, so check health first when sign-in fails after a deploy. Grant the production Vercel identity `roles/datastore.user` on the Firestore project. Direct Firestore client access is denied by the security rules. Rotating a staff code also invalidates that role's sessions. Sessions expire after 12 hours.

The registration CSV, staff codes, and local database are excluded from Git and deployments. See `.env.example` for placeholder values.

## Workspaces

Open Workspaces in the navigation to select an event for the current tab. Organizers can create an empty workspace, or delete one by typing its name and the deletion code (deletion only works when `DELETION_CODE` is configured). Deletion permanently removes the workspace's roster, card batches, assignments, activities, pickup history, and audit entries. Staff codes are shared across workspaces; the selected workspace is per browser tab.

## Compatibility and migration notes

Existing data keeps working across upgrades; nothing needs to be reprinted or reimported.

- Cards printed earlier stay valid. The card code format is unchanged, and existing assignments, entries, and pickups carry over.
- Records created before tracks, Participant IDs, voiding, or activity eligibility existed simply have those fields empty. Activities without an eligibility rule behave as open to everyone.
- Audit entries recorded by older versions keep listing normally; any extra fields they carry are ignored in the audit view.
- If you start mapping a Participant ID column for a roster that was previously imported by email, each row is matched to the existing record by Participant ID or email and merged into it, keeping the linked card and entry history. From then on the Participant ID is the identity, which is what allows shared team emails.
- The original workspace may still be stored under the name "Junction 27"; it displays as "Junction 2027" in the interface and exports. Its stored record and ID are unchanged, and new workspaces are created with the current name.

## Security notes

- Staff access is two shared codes, one per role. Treat them like keys to the venue: share them only with the event staff team, use long random values, and rotate them after the event or whenever someone leaves the team. Anyone with the organizer code can import rosters, void cards, read the audit trail, and export participant data.
- Login and deletion attempts are rate limited per IP, but the counters live in server memory. On serverless hosting each instance counts separately, so the limit is a speed bump against guessing, not a hard lockout. Long random codes are the real protection.
- Volunteers see the minimum they need to run check-in and pickups: they cannot download the roster or export, the full participant list is never sent to their browser, and search results mask email addresses.
- Deletion needs its own code on top of the organizer code, and stays disabled until `DELETION_CODE` is set, so a borrowed organizer session cannot wipe an event.
- Participant data lives in Firestore (or the local SQLite file in development) and is only reachable through the authenticated API. Keep exports on staff devices only.
