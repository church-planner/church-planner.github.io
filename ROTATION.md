# Automatic emails and the Sunday rotation

Everything is driven by the `public.mail_jobs` table (one row per send) and the `send-reminders` and
`invite-member` edge functions. A row is claimed in the database before anything is sent, to limit duplicate runs. Times below are Phoenix time.

| Row | When | What |
|---|---|---|
| `access` | Sat Dec 26, 9:05 AM | App invitation to everyone in People with an email and no login |
| `blockout` | Sat Dec 26, 9:10 AM | "Which days can you not serve?" for the dates and month in `params`, plus this week's dates |
| `requests` | Sat Dec 26, 11 AM | Requests to serve, one email per person. Held for everybody until then |
| `weekly` | Sat Dec 26, 11 AM, then Mondays at 7 PM from Jan 4 | One email with the coming week: services, time to arrive, rehearsals |

Until `requests` is done, no request to serve is emailed, whoever is scheduled. Afterwards a request
goes out as soon as someone is put on a plan. There are no other reminder emails.

To run the same cycle for another month: set `due`, clear `done` and set `params.month` (and
`params.dates`) on the `blockout` and `requests` rows, and add a matching pg_cron entry if the time
is not on the hourly :05 run.

## Rotation rules (`supabase/functions/_shared/rotation.ts`)

- Piano, bass and drums play every Sunday unless one is away. A band member may also cover AVL.
- AVL: the AVL group first (Yedidiah), then Henock or Roland, then Deo.
- Strongest singers: Claudia, Princia, Dan, Grady, Imani and Hope. All six are scheduled every
  Sunday. Nobody is rested automatically: a singer rests by marking a day away or declining.
- Other singers take the microphones that are left free. If more of the six are away than can be
  covered, Claudia/Princia and Dan/Grady are kept from both being off where possible.
- A day marked in "Days I can't serve" counts as away. No answer counts as available.
- What an admin already put on a Sunday is kept; the rotation only fills what is empty.

When the `requests` row comes due, people who marked a day away are taken off the requests they
have not been sent yet, the rotation refills those places, and then the emails go out.

The deployed `send-reminders` function carries a copy of `rotation.ts` beside its `index.ts`.

## Mail controls rollout

The December 26 exception is live in Supabase. The 18:00 UTC timer runs the same dispatcher for both jobs. The next weekly due time advances to January 5 at 02:00 UTC (Monday January 4 at 7 PM in Phoenix) and skips December 28. Weekly messages cover seven days, so the January 2 evening and January 3 services fall between summaries. Service requests are independent.

Apply 20261228_mail_controls.sql before deploying both edge functions and the admin UI. Use the current shared rotation import when bundling. Verify job times after deployment. Never reset a completed job to test it. The history records SMTP acceptance, not inbox receipt. Pause stops future reservations, not mail in flight. A confirmed SMTP rejection can be queued for retry for 24 hours. Uncertain results and access issues require manual review. No password or message body is stored in the delivery ledger.
