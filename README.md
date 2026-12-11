# Junction 27 Fielddesk

Staff use Fielddesk to print unassigned QR badges, attach each badge to an approved participant, and record activity pickups. A card encodes an eight-character ID using a version 1 QR code. Print PDFs on A4 at 100%.

## Local development

Use Node 24 or newer. Run `pnpm install` and `pnpm dev`, then open http://localhost:3027. The first start creates organizer and volunteer access codes in `.data/access.json`. Development data persists in SQLite under `.data`.

## Event setup

1. Sign in as an organizer. Under Participants, select the registration CSV. Check the column numbers in the preview, especially for repeated Name and Email headers. The selected email identifies a participant on reimport.
2. Under ID cards, generate batches of up to 400 and download their PDFs.
3. Under Activities, create one entry per collection opportunity, such as Saturday lunch.
4. Volunteers use the scan desk in assignment or pickup mode. A camera requires HTTPS or localhost and browser permission. The printed ID also works with manual entry. Confirm the participant before recording an assignment or pickup.

## Hosting

The Vercel project serves static files and a Node API. Configure production environment variables ORGANIZER_CODE and VOLUNTEER_CODE with separate random secrets, FIREBASE_PROJECT_ID with the Firestore project ID, and GCP_AUDIENCE with the Google workload identity provider resource audience. Grant the production Vercel identity roles/datastore.user on the event project. Direct Firestore client access is denied. Rotating a staff code also invalidates that role's sessions. Sessions expire after 12 hours.

The CSV, staff codes, and local database are excluded from Git and deployments.

## Event workspaces

Open Workspaces in the navigation to select an event for this tab. Organizers can create an empty workspace or delete a selected event with the deletion password. Deletion removes its roster, card batches, assignments, activities and pickup history. Staff codes are shared across events. Existing records appear in the original Junction 27 workspace.
