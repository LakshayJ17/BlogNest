import { useState } from "react";
import {
  DotsThreeIcon as DotsThree,
  FlagIcon as Flag,
  LinkSimpleIcon as LinkSimple,
  PencilSimpleLineIcon as PencilSimpleLine,
  ProhibitIcon as Prohibit,
  TrashIcon as Trash,
} from "@phosphor-icons/react";
import { toast } from "react-toastify";
import { api, getErrorMessage } from "../lib/api";
import { SITE_URL } from "../config";
import { useAuthStore } from "../store/auth";
import { ConfirmDialog } from "./ConfirmDialog";
import { Menu } from "./ui/Menu";

interface PostMenuProps {
  postId: string;
  authorId?: string;
  isDraft?: boolean;
  /** Called when the story leaves public view: deleted, removed, or its author suspended. */
  onDeleted?: (id: string) => void;
}

type Action = "delete" | "report" | "suspend";

/** Admins remove a story; owners delete their draft or story. */
const DELETE_COPY = {
  remove: {
    menu: "Remove story",
    title: "Remove this story?",
    description: "It will be taken down for everyone and leave the review queue.",
    confirmLabel: "Remove",
    done: "Story removed",
  },
  draft: {
    menu: "Delete draft",
    title: "Delete this draft?",
    description: "This can't be undone.",
    confirmLabel: "Delete",
    done: "Draft deleted",
  },
  story: {
    menu: "Delete story",
    title: "Delete this story?",
    description: "This can't be undone. The story will disappear from BlogNest.",
    confirmLabel: "Delete",
    done: "Story deleted",
  },
} as const;

export function PostMenu({ postId, authorId, isDraft = false, onDeleted }: PostMenuProps) {
  const user = useAuthStore((s) => s.user);
  const fetchUserData = useAuthStore((s) => s.fetchUserData);
  const [confirm, setConfirm] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);

  const isAdmin = user?.role === "admin";
  const isOwner = user !== null && user.id === authorId;
  const deleteCopy = DELETE_COPY[deleteKind(isAdmin, isDraft)];

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${SITE_URL}/blog/${postId}`);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link.");
    }
  };

  const askToReport = () => {
    if (user) setConfirm("report");
    else toast.info("Sign in to report a story.", { toastId: "report-signin" });
  };

  const dialogs = {
    delete: {
      ...deleteCopy,
      tone: "danger",
      run: async () => {
        await api.delete(isAdmin ? `/admin/${postId}` : `/blog/${postId}`);
        onDeleted?.(postId);
        if (isOwner) void fetchUserData();
        return deleteCopy.done;
      },
    },
    report: {
      title: "Report this story?",
      description: "Report stories that are spam, hateful, harmful, or break the law. A moderator will review it.",
      confirmLabel: "Report",
      tone: "primary",
      run: async () => {
        await api.post(`/blog/${postId}/report`);
        return "Thanks. Our team will review this story.";
      },
    },
    suspend: {
      title: "Suspend this author?",
      description:
        "They'll be signed out and can't sign in again, and every story they've published will be hidden. You can lift the suspension from the dashboard.",
      confirmLabel: "Suspend",
      tone: "danger",
      run: async () => {
        await api.post(`/admin/users/${authorId ?? ""}/suspend`);
        onDeleted?.(postId);
        return "Author suspended. Their stories are hidden.";
      },
    },
  } satisfies Record<
    Action,
    {
      title: string;
      description: string;
      confirmLabel: string;
      tone: "danger" | "primary";
      run: () => Promise<string>;
    }
  >;

  const runConfirmed = async (action: Action) => {
    setBusy(true);
    try {
      toast.success(await dialogs[action].run());
      setConfirm(null);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Menu
        label="More actions"
        placement="top"
        triggerClassName="focus-ring relative z-10 inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-bone hover:text-ink"
        trigger={<DotsThree size={20} weight="bold" aria-hidden="true" />}
        items={[
          {
            label: "Edit story",
            icon: PencilSimpleLine,
            to: `/publish/${postId}`,
            hidden: !isOwner || isDraft,
          },
          {
            label: "Copy link",
            icon: LinkSimple,
            onSelect: copyLink,
            hidden: isDraft,
          },
          {
            label: "Report story",
            icon: Flag,
            onSelect: askToReport,
            hidden: isOwner || isAdmin || isDraft,
          },
          {
            label: "Suspend author",
            icon: Prohibit,
            tone: "danger",
            onSelect: () => setConfirm("suspend"),
            hidden: !isAdmin || isOwner || isDraft || authorId === undefined,
          },
          {
            label: deleteCopy.menu,
            icon: Trash,
            tone: "danger",
            onSelect: () => setConfirm("delete"),
            hidden: !isOwner && (!isAdmin || isDraft),
          },
        ]}
      />

      {confirm !== null && (
        <ConfirmDialog
          open
          tone={dialogs[confirm].tone}
          title={dialogs[confirm].title}
          description={dialogs[confirm].description}
          confirmLabel={dialogs[confirm].confirmLabel}
          busy={busy}
          onConfirm={() => runConfirmed(confirm)}
          onCancel={() => setConfirm(null)}
        />
      )}
    </>
  );
}

function deleteKind(isAdmin: boolean, isDraft: boolean): keyof typeof DELETE_COPY {
  if (isAdmin) return "remove";
  return isDraft ? "draft" : "story";
}
