import { useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { toast } from "react-toastify";
import {
  ChartBarIcon as ChartBar,
  FlagIcon as Flag,
  ListChecksIcon as ListChecks,
  ShieldCheckIcon as ShieldCheck,
  UsersThreeIcon as UsersThree,
  type Icon,
} from "@phosphor-icons/react";
import { useApi } from "../hooks";
import { api, getErrorMessage } from "../lib/api";
import type { PostPreview } from "../lib/types";
import { PageShell } from "../components/PageShell";
import { Avatar } from "../components/Avatar";
import { PostedDate } from "../components/PostedDate";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState } from "../components/EmptyState";
import { Loaded } from "../components/Loaded";
import { buttonClasses } from "../components/ui/button";
import { AdminAnalytics } from "../components/admin/AdminAnalytics";
import { SectionHeading, Segmented } from "../components/admin/parts";
import { cn } from "../lib/utils";

/** A moderation log entry. Account actions name the account; post actions name the story. */
type AdminAction = { id: string; createdAt: string; admin: { name: string } } & (
  | { action: "suspend_user" | "unsuspend_user"; details: { name?: string } | null }
  | { action: "remove_post" | "dismiss_reports"; details: { title?: string; reportsAtAction?: number } | null }
);

interface Member {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  joinedAt: string;
  role: "user" | "admin";
  suspendedAt: string | null;
  _count: { posts: number };
}

type MemberFilter = "newest" | "suspended";
type Tab = "overview" | "reports" | "members" | "log";

/** Who the suspend dialog is about. Stories is unknown when suspending from the review queue. */
interface SuspendTarget {
  id: string;
  name: string;
  stories?: number;
}

type Queue = ReturnType<typeof useApi<{ posts: PostPreview[] }>>;

const ghostDanger = "text-tag-red hover:bg-tag-red-bg hover:text-tag-red";
const MEMBER_FILTERS = [
  { value: "newest", label: "Newest" },
  { value: "suspended", label: "Suspended" },
] as const;

/**
 * Each tab loads its own data when opened, so switching tabs always shows fresh numbers.
 * The review queue lives here because the Reports tab shows its size.
 */
export const AdminDashboard = () => {
  const [tab, setTab] = useState<Tab>("overview");
  const queue = useApi<{ posts: PostPreview[] }>("/admin/reported");

  return (
    <PageShell className="max-w-6xl">
      <Helmet>
        <title>Dashboard | BlogNest</title>
        <meta name="robots" content="noindex" />
      </Helmet>

      <header>
        <p className="kicker">Admin</p>
        <h1 className="mt-3 font-serif text-[2.75rem] font-medium leading-[1.05] tracking-[-0.025em] text-ink">Dashboard</h1>
      </header>

      <div
        role="tablist"
        aria-label="Dashboard sections"
        className="mt-8 flex gap-6 overflow-x-auto border-b border-line-strong [scrollbar-width:none]"
      >
        <TabButton id="overview" icon={ChartBar} label="Overview" current={tab} onSelect={setTab} />
        <TabButton
          id="reports"
          icon={Flag}
          label="Reports"
          count={queue.load.state === "ready" ? queue.load.data.posts.length : undefined}
          alert
          current={tab}
          onSelect={setTab}
        />
        <TabButton id="members" icon={UsersThree} label="Members" current={tab} onSelect={setTab} />
        <TabButton id="log" icon={ListChecks} label="Log" current={tab} onSelect={setTab} />
      </div>

      {tab === "overview" && <AdminAnalytics />}
      {tab === "reports" && <ReviewQueue queue={queue} />}
      {tab === "members" && <Members onAccountChange={queue.refresh} />}
      {tab === "log" && <ModerationLog />}
    </PageShell>
  );
};

function ReviewQueue({ queue }: { queue: Queue }) {
  const [removing, setRemoving] = useState<PostPreview | null>(null);
  const [suspending, setSuspending] = useState<SuspendTarget | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const dropFromQueue = (keep: (post: PostPreview) => boolean) => queue.update(({ posts }) => ({ posts: posts.filter(keep) }));

  /** Run a moderation request for one post, then take it off the queue. */
  const moderate = async (post: PostPreview, request: () => Promise<unknown>, done: string) => {
    setBusyId(post.id);
    try {
      await request();
      dropFromQueue((p) => p.id !== post.id);
      toast.success(done);
      setRemoving(null);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const askToSuspend = ({ authorId, author }: PostPreview) => {
    if (authorId !== undefined) setSuspending({ id: authorId, name: author?.name ?? "This author" });
  };

  return (
    <section className="mt-8" aria-labelledby="queue-heading" aria-busy={queue.load.state === "loading"}>
      <SectionHeading id="queue-heading" title="Review queue">
        Most reported first
      </SectionHeading>
      <Loaded load={queue.load} onRetry={queue.retry} loading={<ListSkeleton rows={2} />}>
        {({ posts }) =>
          posts.length === 0 ? (
            <EmptyState
              className="border-t-0"
              icon={ShieldCheck}
              title="Nothing to review"
              description="No one has reported a story. New reports show up here."
            />
          ) : (
            <ul className="divide-y divide-line border-b border-line">
              {posts.map((post) => (
                <li key={post.id} className="grid gap-5 py-7 md:grid-cols-[1fr_auto] md:gap-10">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-tag-red-bg px-2 py-0.5 font-mono text-[10px] font-medium tracking-[0.08em] text-tag-red uppercase">
                        <Flag size={11} weight="fill" aria-hidden="true" />
                        {post.numberOfReports} {post.numberOfReports === 1 ? "report" : "reports"}
                      </span>
                      <span className="flex items-center gap-2 text-[13px] text-muted">
                        <Avatar name={post.author?.name ?? "Anonymous"} src={post.author?.avatar} size="xs" />
                        {post.author?.name}
                        <span aria-hidden="true" className="text-faint">
                          /
                        </span>
                        <PostedDate date={post.date} className="font-mono text-xs" />
                      </span>
                    </div>
                    <h3 className="mt-3 font-serif text-[1.375rem] font-semibold leading-snug tracking-[-0.01em] text-ink">
                      <Link to={`/blog/${post.id}`} className="link-draw focus-ring rounded-sm">
                        {post.title}
                      </Link>
                    </h3>
                    <p className="mt-2 line-clamp-2 font-serif text-[1.0625rem] leading-relaxed text-muted">{post.excerpt}</p>
                  </div>
                  <div className="flex flex-wrap items-start gap-2 md:flex-col md:items-stretch">
                    <button
                      type="button"
                      onClick={() =>
                        moderate(post, () => api.post(`/admin/${post.id}/dismiss`), "Reports cleared. The story stays up.")
                      }
                      disabled={busyId === post.id}
                      className={buttonClasses({ variant: "secondary", size: "sm" })}
                    >
                      Keep, clear reports
                    </button>
                    <button
                      type="button"
                      onClick={() => setRemoving(post)}
                      disabled={busyId === post.id}
                      className={buttonClasses({ variant: "danger", size: "sm" })}
                    >
                      Remove story
                    </button>
                    {post.authorId !== undefined && (
                      <button
                        type="button"
                        onClick={() => askToSuspend(post)}
                        disabled={busyId === post.id}
                        className={buttonClasses({ variant: "ghost", size: "sm", className: ghostDanger })}
                      >
                        Suspend author
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>

      {removing && (
        <ConfirmDialog
          open
          title="Remove this story?"
          description={`"${removing.title}" will be taken down for everyone.`}
          confirmLabel="Remove"
          busy={busyId === removing.id}
          onConfirm={() => moderate(removing, () => api.delete(`/admin/${removing.id}`), "Story removed")}
          onCancel={() => setRemoving(null)}
        />
      )}
      {suspending && (
        <SuspendDialog
          target={suspending}
          onClose={() => setSuspending(null)}
          onDone={() => {
            // Their stories are hidden now, so they leave the queue at once.
            dropFromQueue((p) => p.authorId !== suspending.id);
            queue.refresh();
          }}
        />
      )}
    </section>
  );
}

function Members({ onAccountChange }: { onAccountChange: () => void }) {
  const [filter, setFilter] = useState<MemberFilter>("newest");
  const { load, retry, refresh } = useApi<{ users: Member[] }>("/admin/users", { filter });
  const [suspending, setSuspending] = useState<SuspendTarget | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // A suspension hides or restores stories everywhere, so the queue refreshes too.
  const changed = () => {
    refresh();
    onAccountChange();
  };

  const liftSuspension = async (member: Member) => {
    setBusyUserId(member.id);
    try {
      await api.post(`/admin/users/${member.id}/unsuspend`);
      changed();
      toast.success(`${member.name} can sign in again. Their stories are back.`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <section className="mt-8" aria-labelledby="members-heading" aria-busy={load.state === "loading"}>
      <SectionHeading id="members-heading" title="Members">
        <Segmented label="Show members" options={MEMBER_FILTERS} value={filter} onChange={setFilter} />
      </SectionHeading>
      <Loaded load={load} onRetry={retry} loading={<ListSkeleton rows={3} />}>
        {({ users }) =>
          users.length === 0 ? (
            <EmptyState
              className="border-t-0"
              icon={UsersThree}
              title={filter === "suspended" ? "No suspended accounts" : "No members yet"}
              description={
                filter === "suspended"
                  ? "Accounts you suspend show up here, so you can lift the suspension later."
                  : "New accounts show up here as people sign up."
              }
            />
          ) : (
            <ul className="divide-y divide-line border-b border-line">
              {users.map((member) => (
                <li key={member.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={member.name} src={member.avatar} size="sm" />
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-medium text-ink">
                        <span className="truncate">{member.name}</span>
                        {member.role === "admin" && <MemberTag tone="green">Admin</MemberTag>}
                        {member.suspendedAt !== null && <MemberTag tone="red">Suspended</MemberTag>}
                      </p>
                      {/* Wraps to two lines on narrow screens instead of cutting off the details. */}
                      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 font-mono text-xs text-muted">
                        <span className="max-w-full truncate">{member.email}</span>
                        <span aria-hidden="true" className="hidden text-faint sm:inline">
                          /
                        </span>
                        <span>
                          {member.suspendedAt
                            ? `suspended ${formatDay(member.suspendedAt)}`
                            : `joined ${formatDay(member.joinedAt)}`}
                          <span aria-hidden="true" className="px-1.5 text-faint">
                            /
                          </span>
                          {member._count.posts} {member._count.posts === 1 ? "story" : "stories"}
                        </span>
                      </p>
                    </div>
                  </div>
                  {member.role !== "admin" &&
                    (member.suspendedAt ? (
                      <button
                        type="button"
                        onClick={() => liftSuspension(member)}
                        disabled={busyUserId === member.id}
                        className={buttonClasses({ variant: "secondary", size: "sm" })}
                      >
                        Lift suspension
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSuspending({ id: member.id, name: member.name, stories: member._count.posts })}
                        disabled={busyUserId === member.id}
                        className={buttonClasses({ variant: "ghost", size: "sm", className: ghostDanger })}
                      >
                        Suspend
                      </button>
                    ))}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      {suspending && <SuspendDialog target={suspending} onClose={() => setSuspending(null)} onDone={changed} />}
    </section>
  );
}

function ModerationLog() {
  const { load, retry } = useApi<{ actions: AdminAction[] }>("/admin/actions");
  return (
    <section className="mt-8" aria-labelledby="log-heading" aria-busy={load.state === "loading"}>
      <SectionHeading id="log-heading" title="Moderation log">
        Last 50 actions
      </SectionHeading>
      <Loaded load={load} onRetry={retry} loading={<ListSkeleton rows={3} />}>
        {({ actions }) =>
          actions.length === 0 ? (
            <p className="py-7 text-sm text-muted">No moderation actions yet. Each one you take is recorded here.</p>
          ) : (
            <ol className="divide-y divide-line border-b border-line">
              {actions.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-4">
                  <p className="min-w-0 text-[15px] text-ink">
                    <span className="font-medium">{entry.admin.name}</span> <LogText entry={entry} />
                  </p>
                  <time dateTime={entry.createdAt} className="font-mono text-xs text-muted tabular-nums">
                    {formatLogTime(entry.createdAt)}
                  </time>
                </li>
              ))}
            </ol>
          )
        }
      </Loaded>
    </section>
  );
}

/** Confirms and runs a suspension, then tells the caller so it can refresh its lists. */
function SuspendDialog({ target, onClose, onDone }: { target: SuspendTarget; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const suspend = async () => {
    setBusy(true);
    try {
      await api.post(`/admin/users/${target.id}/suspend`);
      onDone();
      toast.success(`${target.name} is suspended. Their stories are hidden.`);
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ConfirmDialog
      open
      title={`Suspend ${target.name}?`}
      description={suspendDescription(target)}
      confirmLabel="Suspend"
      busy={busy}
      onConfirm={suspend}
      onCancel={onClose}
    />
  );
}

function ListSkeleton({ rows }: { rows: number }) {
  return (
    <div className="divide-y divide-line" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="animate-pulse py-7">
          <div className="h-3 w-40 rounded-full bg-line" />
          <div className="mt-4 h-5 w-2/3 rounded bg-line" />
        </div>
      ))}
    </div>
  );
}

function formatLogTime(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function suspendDescription({ stories }: SuspendTarget): string {
  const signedOut = "They'll be signed out and can't sign in again.";
  if (stories === undefined) return `${signedOut} Every story they've published will be hidden until you lift the suspension.`;
  if (stories === 0) return `${signedOut} They haven't published any stories. You can lift the suspension at any time.`;
  return `${signedOut} Their ${stories} published ${stories === 1 ? "story" : "stories"} will be hidden until you lift the suspension.`;
}

/** What the admin did, and to which account or story. */
function LogText({ entry }: { entry: AdminAction }) {
  switch (entry.action) {
    case "suspend_user":
    case "unsuspend_user":
      return (
        <>
          {entry.action === "suspend_user" ? "suspended" : "lifted the suspension on"}{" "}
          <span className="font-medium">{entry.details?.name ?? "an account"}</span>
        </>
      );
    case "remove_post":
    case "dismiss_reports": {
      const count = entry.details?.reportsAtAction ?? 0;
      return (
        <>
          {entry.action === "remove_post" ? "removed" : `cleared ${count} ${count === 1 ? "report" : "reports"} on`}{" "}
          <span className="font-serif italic">{entry.details?.title ?? "a story"}</span>
        </>
      );
    }
  }
}
function MemberTag({ tone, children }: { tone: "red" | "green"; children: string }) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 font-mono text-[10px] font-medium tracking-[0.08em] uppercase",
        tone === "red" ? "bg-tag-red-bg text-tag-red" : "bg-tag-green-bg text-tag-green",
      )}
    >
      {children}
    </span>
  );
}

function TabButton({
  id,
  icon: TabIcon,
  label,
  count,
  alert = false,
  current,
  onSelect,
}: {
  id: Tab;
  icon: Icon;
  label: string;
  count?: number;
  alert?: boolean;
  current: Tab;
  onSelect: (tab: Tab) => void;
}) {
  const selected = current === id;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={() => onSelect(id)}
      className={cn(
        "focus-ring -mb-px inline-flex shrink-0 cursor-pointer items-center gap-2 border-b-2 pb-3 text-sm transition-colors",
        selected ? "border-accent font-medium text-ink" : "border-transparent text-muted hover:text-ink",
      )}
    >
      <TabIcon size={16} aria-hidden="true" />
      {label}
      {count !== undefined && count > 0 && (
        <span
          className={cn(
            "rounded-full px-1.5 py-px font-mono text-[10px] tabular-nums",
            alert ? "bg-tag-red-bg text-tag-red" : "bg-bone text-muted",
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}
