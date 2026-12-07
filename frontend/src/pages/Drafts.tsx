import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { NotebookIcon as Notebook, NotePencilIcon as NotePencil } from "@phosphor-icons/react";
import { useApi } from "../hooks";
import type { PostPreview } from "../lib/types";
import { PageShell } from "../components/PageShell";
import { BlogCard } from "../components/BlogCard";
import { BlogListSkeleton } from "../components/BlogSkeleton";
import { EmptyState } from "../components/EmptyState";
import { Loaded } from "../components/Loaded";
import { buttonClasses } from "../components/ui/button";

export const Drafts = () => {
  const { load, retry, update } = useApi<{ drafts: PostPreview[] }>("/blog/drafts");
  const removeDraft = (id: string) => update(({ drafts }) => ({ drafts: drafts.filter((d) => d.id !== id) }));
  const count = load.state === "ready" ? load.data.drafts.length : 0;

  return (
    <PageShell>
      <Helmet>
        <title>Drafts | BlogNest</title>
        <meta name="robots" content="noindex" />
      </Helmet>

      <header className="flex flex-col gap-6 border-b border-line-strong pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="kicker">Only you can see these</p>
          <h1 className="mt-3 font-serif text-[2.75rem] font-medium leading-[1.05] tracking-[-0.025em] text-ink">
            Drafts
            {count > 0 && (
              <span className="ml-3 align-middle font-mono text-base font-normal tracking-normal text-faint">{count}</span>
            )}
          </h1>
        </div>
        <Link to="/publish" className={buttonClasses({ variant: "secondary", className: "self-start sm:self-auto" })}>
          <NotePencil size={16} aria-hidden="true" />
          New story
        </Link>
      </header>

      <section aria-label="Drafts" aria-busy={load.state === "loading"}>
        <Loaded load={load} onRetry={retry} loading={<BlogListSkeleton count={3} />}>
          {({ drafts }) =>
            drafts.length === 0 ? (
              <EmptyState
                className="border-t-0"
                icon={Notebook}
                title="No drafts yet"
                description="Start a story and save it as a draft. It waits here until you publish it."
                action={
                  <Link to="/publish" className={buttonClasses()}>
                    Start a story
                  </Link>
                }
              />
            ) : (
              <div className="divide-y divide-line border-b border-line">
                {drafts.map((draft) => (
                  <BlogCard key={draft.id} post={draft} onDeleted={removeDraft} />
                ))}
              </div>
            )
          }
        </Loaded>
      </section>
    </PageShell>
  );
};
