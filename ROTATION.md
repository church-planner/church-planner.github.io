# Automatic emails and the Sunday rotation

Everything is driven by the `public.mail_jobs` table (one row per send) and the `send-reminders` and
`invite-member` edge functions. A row is claimed in the database before anything is sent, so a send
cannot go out twice. Times below are Phoenix time.

| Row | When | What |
|---|---|---|
| `access` | Wed Dec 23, 3:10 PM | App invitation to everyone in People with an email and no login |
| `blockout` | Wed Dec 23, 3:15 PM | "Which days can you not serve?" for the dates and month in `params`, plus this week's dates |
| `requests` | Fri Dec 25, 9:01 AM | Requests to serve, one email per person. Held for everybody until then |
| `weekly` | Mondays, 7:00 PM | One email with the coming week: services, time to arrive, rehearsals |

Until `requests` is done, no request to serve is emailed, whoever is scheduled. Afterwards a request
goes out as soon as someone is put on a plan. There are no other reminder emails.

To run the same cycle for another month: set `due`, clear `done` and set `params.month` (and
`params.dates`) on the `blockout` and `requests` rows, and add a matching pg_cron entry if the time
is not on the hourly :05 run.

## Rotation rules (`supabase/functions/_shared/rotation.ts`)

- Piano, bass and drums play every Sunday unless one is away. A band member may also cover AVL.
- AVL: the AVL group first (Yedidiah), then Henock or Roland, then Deo.
- Strongest singers: Claudia, Princia, Dan, Grady, Imani and Hope. All six sing on the first Sunday
  of the month. On the other Sundays four of them sing and two rest, with the other singers on
  microphones 5 and 6.
- Claudia and Princia never rest on the same Sunday; neither do Dan and Grady.
- Nobody rests two Sundays running, and whoever was off on the previous month's last Sunday is not
  rested on the first rest Sunday.
- A day marked in "Days I can't serve" counts as away. No answer counts as available.
- What an admin already put on a Sunday is kept; the rotation only fills what is empty.

When the `requests` row comes due, people who marked a day away are taken off the requests they
have not been sent yet, the rotation refills those places, and then the emails go out.

The deployed `send-reminders` function carries a copy of `rotation.ts` beside its `index.ts`.
