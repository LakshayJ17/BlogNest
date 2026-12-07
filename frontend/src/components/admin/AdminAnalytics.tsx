import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { HeartIcon as Heart } from "@phosphor-icons/react";
import { useApi } from "../../hooks";
import { AI_LABEL } from "../../lib/types";
import { Avatar } from "../Avatar";
import { Loaded } from "../Loaded";
import { cn } from "../../lib/utils";
import { SectionHeading, Segmented } from "./parts";

type Range = 7 | 30 | 90;

interface DailyRow {
  day: string;
  signups: number;
  stories: number;
  likes: number;
}

export interface Analytics {
  days: Range;
  totals: {
    members: number;
    newMembers: number;
    writers: number;
    suspended: number;
    googleAccounts: number;
    published: number;
    drafts: number;
    aiAssisted: number;
    likes: number;
    newLikes: number;
    openReports: number;
  };
  moderation: Partial<Record<"dismiss_reports" | "remove_post" | "suspend_user" | "unsuspend_user", number>>;
  daily: DailyRow[];
  topics: { label: string; stories: number }[];
  topStories: { id: string; title: string; date: string; author: string; likes: number }[];
  topWriters: { id: string; name: string; avatar: string | null; stories: number; likes: number }[];
}

const RANGES = ([7, 30, 90] as const).map((days) => ({ value: days, label: `${days} days` }));

/** Site analytics: totals, daily activity, topics, top stories and writers. */
export function AdminAnalytics() {
  const [range, setRange] = useState<Range>(30);
  const { load, retry } = useApi<Analytics>("/admin/analytics", { days: range });

  return (
    <div aria-busy={load.state === "loading"}>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">Activity counts use UTC days, today included.</p>
        <Segmented label="Time range" options={RANGES} value={range} onChange={setRange} />
      </div>
      <Loaded load={load} onRetry={retry} loading={<div className="mt-6 h-[36rem] animate-pulse rounded-lg bg-bone" />}>
        {(data) => <Report data={data} />}
      </Loaded>
    </div>
  );
}

function Report({ data }: { data: Analytics }) {
  const { totals: t, days, daily, moderation } = data;
  const sum = (key: keyof Omit<DailyRow, "day">) => daily.reduce((n, row) => n + row[key], 0);
  const topics = data.topics.filter((row) => row.label !== AI_LABEL);
  const topTopic = topics[0]?.stories ?? 1;
  const moderationTotal = Object.values(moderation).reduce((n, v) => n + v, 0);
  const moderationDetail = [
    plural(moderation.remove_post, "removal"),
    plural(moderation.dismiss_reports, "dismissal"),
    plural(moderation.suspend_user, "suspension"),
    plural(moderation.unsuspend_user, "lifted suspension"),
  ].filter((part) => part !== "");

  return (
    <>
      <dl className="mt-6 grid grid-cols-2 border-t border-l border-line sm:grid-cols-3 lg:grid-cols-6">
        <Tile label="Members" value={t.members} note={`+${t.newMembers} in ${days} days`} />
        <Tile label="Writers" value={t.writers} note="with a public story" />
        <Tile label="Published" value={t.published} note={`${t.drafts} ${t.drafts === 1 ? "draft" : "drafts"} waiting`} />
        <Tile label="Likes" value={t.likes} note={`+${t.newLikes} in ${days} days`} />
        <Tile label="Open reports" value={t.openReports} note="in the review queue" alert={t.openReports > 0} />
        <Tile label="Suspended" value={t.suspended} note="accounts" />
      </dl>

      <section aria-labelledby="activity-heading" className="mt-12">
        <SectionHeading id="activity-heading" title="Activity">{`Last ${days} days`}</SectionHeading>
        <div className="mt-6 grid gap-8 md:grid-cols-3">
          <DailyBars title="New members" unit={["sign-up", "sign-ups"]} total={sum("signups")} rows={daily} pick="signups" />
          <DailyBars title="Stories published" unit={["story", "stories"]} total={sum("stories")} rows={daily} pick="stories" />
          <DailyBars title="Likes" unit={["like", "likes"]} total={sum("likes")} rows={daily} pick="likes" />
        </div>
      </section>

      <div className="mt-12 grid gap-12 md:grid-cols-2">
        <section aria-labelledby="topics-heading">
          <SectionHeading id="topics-heading" title="Topics">Public stories</SectionHeading>
          {topics.length === 0 && <p className="py-6 text-sm text-muted">No stories have a topic yet.</p>}
          <ul className="mt-4 space-y-3">
            {topics.map((row) => (
              <li key={row.label} className="grid grid-cols-[7.5rem_1fr_2rem] items-center gap-3 text-sm">
                <span className="truncate text-ink-soft">{row.label}</span>
                <span className="h-3 rounded-r-[4px] bg-accent" style={{ width: `${(row.stories / topTopic) * 100}%` }} />
                <span className="text-right font-mono text-xs tabular-nums text-ink">{row.stories}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="mix-heading">
          <SectionHeading id="mix-heading" title="At a glance" />
          <dl className="mt-2 divide-y divide-line">
            <Fact label="AI-assisted stories" value={`${t.aiAssisted} of ${t.published}`} />
            <Fact label="Google sign-in accounts" value={`${t.googleAccounts} of ${t.members}`} />
            <Fact label="Email and password accounts" value={`${t.members - t.googleAccounts} of ${t.members}`} />
            <Fact label={`Moderation actions, ${days} days`} value={`${moderationTotal}`} detail={moderationDetail.join(", ")} />
          </dl>
        </section>
      </div>

      <div className="mt-12 grid gap-12 md:grid-cols-2">
        <section aria-labelledby="top-stories-heading">
          <SectionHeading id="top-stories-heading" title="Most liked stories">All time</SectionHeading>
          {data.topStories.length === 0 && <p className="py-6 text-sm text-muted">No public stories yet.</p>}
          <ol className="divide-y divide-line">
            {data.topStories.map((story, i) => (
              <li key={story.id} className="flex items-baseline gap-4 py-3.5">
                <span className="w-4 font-mono text-xs text-faint tabular-nums">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <Link
                    to={`/blog/${story.id}`}
                    className="link-draw focus-ring line-clamp-1 rounded-sm font-serif text-[1.0625rem] text-ink"
                  >
                    {story.title}
                  </Link>
                  <p className="mt-0.5 text-xs text-muted">{story.author}</p>
                </div>
                <LikeCount value={story.likes} />
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="top-writers-heading">
          <SectionHeading id="top-writers-heading" title="Top writers">By likes received</SectionHeading>
          {data.topWriters.length === 0 && <p className="py-6 text-sm text-muted">No writers yet.</p>}
          <ol className="divide-y divide-line">
            {data.topWriters.map((writer, i) => (
              <li key={writer.id} className="flex items-center gap-4 py-3">
                <span className="w-4 font-mono text-xs text-faint tabular-nums">{i + 1}</span>
                <Avatar name={writer.name} src={writer.avatar} size="xs" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] text-ink">{writer.name}</p>
                  <p className="text-xs text-muted">{plural(writer.stories, "story", "stories")}</p>
                </div>
                <LikeCount value={writer.likes} />
              </li>
            ))}
          </ol>
        </section>
      </div>

      <p className="mt-12 text-xs text-faint">Page views aren't recorded by BlogNest, so reader traffic isn't shown here.</p>
    </>
  );
}

/** "3 removals", or "" for none. */
function plural(n: number | undefined, one: string, many = `${one}s`): string {
  if (n === undefined || n === 0) return "";
  return `${n} ${n === 1 ? one : many}`;
}

function Tile({ label, value, note, alert = false }: { label: string; value: number; note: string; alert?: boolean }) {
  return (
    <div className="border-r border-b border-line px-4 py-5">
      <dt className="font-mono text-[11px] tracking-[0.12em] text-muted uppercase">{label}</dt>
      <dd className={cn("mt-2 font-serif text-3xl font-medium tabular-nums", alert ? "text-tag-red" : "text-ink")}>{value}</dd>
      <p className="mt-1 text-xs text-muted">{note}</p>
    </div>
  );
}

function Fact({ label, value, detail = "" }: { label: string; value: string; detail?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3.5">
      <dt className="text-sm text-ink-soft">
        {label}
        {detail && <span className="mt-0.5 block text-xs text-muted">{detail}</span>}
      </dt>
      <dd className="font-mono text-sm tabular-nums text-ink">{value}</dd>
    </div>
  );
}

function LikeCount({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-1 font-mono text-xs tabular-nums text-ink">
      <Heart size={12} weight="fill" className="text-accent" aria-hidden="true" />
      {value}
      <span className="sr-only">{value === 1 ? "like" : "likes"}</span>
    </span>
  );
}

const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Centre the tooltip over its bar, but pin it to the chart's edge near either end so it never spills out. */
function tooltipPosition(at: number): CSSProperties {
  if (at < 0.2) return { left: 0 };
  if (at > 0.8) return { right: 0 };
  return { left: `${at * 100}%`, transform: "translateX(-50%)" };
}

/** One series of daily counts as thin bars, with a hover readout and a table for screen readers. */
function DailyBars({
  title,
  unit,
  total,
  rows,
  pick,
}: {
  title: string;
  unit: [string, string];
  total: number;
  rows: DailyRow[];
  pick: keyof Omit<DailyRow, "day">;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const count = (n: number) => `${n} ${n === 1 ? unit[0] : unit[1]}`;
  const peak = Math.max(0, ...rows.map((row) => row[pick]));
  const active = hover === null ? undefined : rows[hover];
  const first = rows[0];
  const last = rows[rows.length - 1];

  return (
    <figure>
      <figcaption className="flex items-baseline justify-between">
        <span className="text-sm font-medium text-ink">{title}</span>
        <span className="font-mono text-xs tabular-nums text-muted">{count(total)}</span>
      </figcaption>

      <div className="relative mt-3">
        {active !== undefined && hover !== null && (
          <div
            role="status"
            className="pointer-events-none absolute -top-2 z-10 -translate-y-full whitespace-nowrap rounded-md border border-line bg-surface px-2 py-1 font-mono text-[11px] text-ink shadow-sm"
            style={tooltipPosition((hover + 0.5) / rows.length)}
          >
            {shortDay(active.day)}: {count(active[pick])}
          </div>
        )}
        <div
          className="flex h-28 items-end gap-[2px] border-b border-line-strong"
          aria-hidden="true"
          onMouseLeave={() => setHover(null)}
        >
          {rows.map((row, i) => (
            <div key={row.day} className="flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)}>
              <div
                className={cn("w-full rounded-t-[4px] transition-colors", hover === i ? "bg-accent-strong" : "bg-accent")}
                style={{ height: `${(row[pick] / Math.max(1, peak)) * 100}%`, minHeight: row[pick] > 0 ? 2 : 0 }}
              />
            </div>
          ))}
        </div>
        {first !== undefined && last !== undefined && (
          <div className="mt-1.5 flex justify-between font-mono text-[10px] text-faint" aria-hidden="true">
            <span>{shortDay(first.day)}</span>
            <span>peak {peak}</span>
            <span>{shortDay(last.day)}</span>
          </div>
        )}
      </div>

      <table className="sr-only">
        <caption>{title} per day</caption>
        <tbody>
          {rows.map((row) => (
            <tr key={row.day}>
              <th scope="row">{row.day}</th>
              <td>{row[pick]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
