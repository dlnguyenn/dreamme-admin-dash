/** The answer of organic_pipeline_videos: drafts and posts from the Organic Pipeline tab. Pure, so it is tested. */
import { stageOf, type OrganicPost, type Stage } from "@/lib/organic-pipeline";

export interface OrganicFilter {
  stage?: Stage | "all";
  account?: string;
  limit?: number;
}

/** Named fields only. The text columns are newer than the table, so a missing one reads as null. */
export function organicAnswer(posts: OrganicPost[], f: OrganicFilter) {
  const stage = f.stage ?? "draft";
  const account = f.account?.trim().toLowerCase();
  const hits = posts
    .filter((p) => (stage === "all" || stageOf(p.status) === stage) && (!account || (p.account_name ?? "").toLowerCase().includes(account)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.post_id.localeCompare(b.post_id));
  const videos = hits.slice(0, f.limit ?? 50).map((p) => ({
    post_id: p.post_id,
    account: p.account_name,
    platform: p.platform,
    kept_in: p.source,
    stage: stageOf(p.status),
    do_not_post: p.hold_reason ?? null,
    notes: p.notes ?? null,
    video: p.video,
    story: p.story_label ?? p.story,
    repost_of: p.repost_of,
    first_line: p.first_line,
    full_text: p.full_text ?? null,
    caption: p.caption,
    video_url: p.media_url,
    thumbnail_url: p.thumbnail_url,
    post_url: p.post_url,
    posted_at: p.posted_at,
    added: p.created_at,
  }));
  return {
    matched: hits.length,
    shown: videos.length,
    on_hold: hits.filter((p) => p.hold_reason).length,
    ...(hits.length ? {} : { note: "Nothing matched. Try stage all, or leave the account out." }),
    videos,
  };
}
