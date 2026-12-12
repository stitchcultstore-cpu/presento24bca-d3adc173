# Presento topic assignment and period absence flow

## User experience
- Add an Admin Topics tab to upload and replace exactly 55 unique, non-empty topics from Excel, show the current topic list and remaining count, and download a fill-in template.
- After the wheel lands, show the student and a randomly selected topic with choices to proceed or mark the student absent and immediately spin again.
- Exclude absent students only for the current date and timetable period; keep the list out of the admin’s pre-selection flow.
- Start a one-minute preparation timer on the student's Start click, then automatically begin the two-minute presentation timer; retain pause, reset, review, and restart behavior.

## Technical details
- Reuse the existing `app_settings` store for the topic catalogue/remaining pool and date-period absence lists; no new database table or migration is needed.
- Validate topic count, empties, and case-insensitive duplicates in both the upload interface and the protected admin server function.
- Consume a topic only when a presentation is recorded, so skipping an absent student does not burn a topic; store the chosen topic on the presentation record.
- Verify the changed classroom and admin flows in the running preview and inspect the resulting build status.