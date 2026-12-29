import {
  useWorkspace,
  type PluginComposerPillItemProps,
  type PluginWorkspaceRowBadgeItemProps,
} from "@getpaseo/plugin/client";
import { ComposerPill, WorkspaceRowBadge } from "@getpaseo/plugin/client/ui";
import { GITEA_ICON } from "./icons";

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

export function GiteaWorkspaceBadge({ workspaceId }: PluginWorkspaceRowBadgeItemProps) {
  const encoded = useWorkspace(workspaceId, (workspace) => readLinkedGitea(workspace.metadata));
  if (!encoded) return null;
  const [, repo, num] = encoded.split("|");
  const shortRepo = repo.includes("/") ? repo.split("/")[1] : repo;
  return (
    <WorkspaceRowBadge
      icon={GITEA_ICON}
      label={`${shortRepo}#${num}`}
      tone="info"
      accessibilityLabel={`Gitea ${repo}#${num}`}
    />
  );
}

export function GiteaComposerPill({ workspaceId, openScreen }: PluginComposerPillItemProps) {
  const encoded = useWorkspace(workspaceId, (workspace) => readLinkedGitea(workspace.metadata));
  if (!encoded) return null;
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
