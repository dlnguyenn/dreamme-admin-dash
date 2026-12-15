# Ad comments

Once a day `/api/cron/ad-comments` reads the Facebook and Instagram comments on our Meta
ads (active, or ran in the last 14 days, so a paused ad's last comments aren't missed), sorts them with Claude, and emails Dan only when a new one needs him. The Ad
comments tab shows the list. The check
reads Meta and never writes. Dan hides or replies with the tab's buttons, or on Facebook or
Instagram, where the next check notices and closes the row.

- Rules, suggested replies, email: `src/lib/ad-comments.ts` (pure, `tests/ad-comments.test.ts`)
- Meta reads (GET only): `src/lib/ad-comments-collect.ts`
- Hide, unhide, reply: `src/lib/ad-comments-act.ts`, called only by `/api/ad-comments/act`, which
  only answers an admin signed in with Google (no tokens, Claude sessions or local dev). Needs
  `pages_manage_engagement` and `instagram_manage_comments`. The row moves first, so a reply can't go out twice
- One run: `src/lib/ad-comments-run.ts`. Tables: `ad_comments`, `ad_comment_checks` (migration 0168)
- `?dry=1` on the cron reads and sorts, saves and sends nothing. It returns counts, never text.

## What it can read

| Where | Readable | Needs |
|---|---|---|
| Posts our own Page owns (Facebook) | yes | `pages_read_engagement`, `pages_read_user_content` |
| Instagram, our ads and creators' | yes | `instagram_basic`, `instagram_manage_comments` |
| Facebook posts owned by a creator's Page | no | moderation access on the creator's Page, or Meta's Page Public Content Access (app review and business verification) |
| Threads | no | a separate Threads login |

For the last two, Meta's own comment count per ad is watched, and a rise goes in the email.

The login's data access ends 90 days after the last Login with Facebook, even when the token
itself never expires. The check emails a reminder 7 days before.

## Next to the price auto-replier

`/api/cron/price-comment-replies` is older and does write: it answers price questions and
hides comments naming a rival app. It gets a day to do so before either shows up here.

No author name or id is stored. A name typed inside a comment (Facebook puts one at the start of
a reply) stays in its text.

The repo is public: no real comments, names or ad names in code, tests, fixtures or PRs.
