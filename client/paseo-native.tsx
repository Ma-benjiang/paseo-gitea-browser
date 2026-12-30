import {
  useRpc,
  useWorkspace,
  type PluginComposerPillItemProps,
  type PluginWorkspaceRowBadgeItemProps,
} from "@getpaseo/plugin/client";
import {
  ComposerPill,
  WorkspaceRowBadge,
  type WorkspaceRowBadgeTone,
} from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { isLookupBranch, TONE_TEXT, toneOf, type Tone } from "../shared/helpers";
import { pullByBranchRpc, type Task } from "../shared/protocol";
import { giteaKeys, pullByBranchQueue } from "./api";
import { GITEA_ICON } from "./icons";
import { stateIconName } from "./ui-parts";

function readLinkedGitea(metadata: Readonly<Record<string, unknown>>): string | null {
  const repo = metadata["gitea.repo"];
  const num = metadata["gitea.number"];
  const kind = metadata["gitea.kind"];
  if (typeof repo !== "string" || typeof num !== "number" || !Number.isFinite(num)) {
    return null;
  }
  const normalizedKind = kind === "issues" ? "issues" : "pulls";
  return `${normalizedKind}|${repo}|${num}`;
}

function shortRepoName(repo: string): string {
  return repo.includes("/") ? repo.split("/")[1] : repo;
}

const BADGE_TONE_BY_STATE: Record<Tone, WorkspaceRowBadgeTone> = {
  open: "success",
  merged: "info",
  closed: "danger",
  draft: "muted",
};

function useWorkspaceBranchPull(
  hostId: string,
  workspaceId: string,
  skip: boolean,
  options?: { staleTime?: number; refetchOnWindowFocus?: boolean },
): Task | null {
  const fetchPullByBranch = useRpc(pullByBranchRpc);
  const lookupKey = useWorkspace(workspaceId, (ws) => {
    if (ws.projectKind && ws.projectKind !== "git") return null;
    if (!ws.directory || !isLookupBranch(ws.branch)) return null;
    return `${ws.directory}\0${ws.branch.trim()}`;
  });
  const sepIdx = lookupKey ? lookupKey.indexOf("\0") : -1;
  const cwd = sepIdx > 0 ? lookupKey!.slice(0, sepIdx) : "";
  const branch = sepIdx > 0 ? lookupKey!.slice(sepIdx + 1) : "";

  const query = useQuery({
    queryKey: giteaKeys.pullByBranch(hostId, cwd, branch),
    queryFn: async () => {
      const res = await pullByBranchQueue(() => fetchPullByBranch({ cwd, branch }));
      return res.ok ? res.value : null;
    },
    enabled: !skip && Boolean(cwd && branch),
    staleTime: options?.staleTime ?? 45_000,
    gcTime: 10 * 60_000,
    refetchOnWindowFocus: options?.refetchOnWindowFocus ?? false,
    retry: false,
  });

  return skip ? null : (query.data ?? null);
}

export function GiteaWorkspaceBadge({ host, workspaceId }: PluginWorkspaceRowBadgeItemProps) {
  const encoded = useWorkspace(workspaceId, (workspace) => readLinkedGitea(workspace.metadata));
  const branchPull = useWorkspaceBranchPull(host.id, workspaceId, Boolean(encoded), {
    staleTime: 2 * 60_000,
    refetchOnWindowFocus: false,
  });

  if (encoded) {
    const [, repo, num] = encoded.split("|");
    return (
      <WorkspaceRowBadge
        icon={GITEA_ICON}
        label={`${shortRepoName(repo)}#${num}`}
        tone="info"
        accessibilityLabel={`Gitea ${repo}#${num}`}
      />
    );
  }

  if (!branchPull) return null;
  const tone = toneOf(branchPull);
  return (
    <WorkspaceRowBadge
      icon={GITEA_ICON}
      label={`${shortRepoName(branchPull.repo)}#${branchPull.number}`}
      tone={BADGE_TONE_BY_STATE[tone]}
      accessibilityLabel={`Gitea PR ${branchPull.repo}#${branchPull.number} (${TONE_TEXT[tone]})`}
    />
  );
}

export function GiteaComposerPill({ host, workspaceId, openScreen }: PluginComposerPillItemProps) {
  const encoded = useWorkspace(workspaceId, (workspace) => readLinkedGitea(workspace.metadata));
  const branchPull = useWorkspaceBranchPull(host.id, workspaceId, Boolean(encoded), {
    staleTime: 45_000,
    refetchOnWindowFocus: true,
  });

  if (encoded) {
    const [kind, repo, num] = encoded.split("|");
    return (
      <ComposerPill
        icon={kind === "issues" ? "CircleDot" : "GitPullRequest"}
        label={`#${num}`}
        title={`在 Gitea Browser 中打开 ${repo}#${num}`}
        onPress={() =>
          openScreen({
            screenId: "main",
            params: { repo, kind, number: num },
          })
        }
      />
    );
  }

  if (!branchPull) return null;
  const tone = toneOf(branchPull);
  return (
    <ComposerPill
      icon={stateIconName(branchPull)}
      label={`#${branchPull.number}`}
      title={`${branchPull.repo}#${branchPull.number} · ${branchPull.title}（${TONE_TEXT[tone]}）`}
      onPress={() =>
        openScreen({
          screenId: "main",
          params: { repo: branchPull.repo, kind: "pulls", number: String(branchPull.number) },
        })
      }
    />
  );
}
