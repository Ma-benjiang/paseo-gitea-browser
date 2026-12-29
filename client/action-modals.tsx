import {
  getPaseoClient,
  useHosts,
  useRpc,
  useSettings,
  type PluginHostProps,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  defaultAgentPrompt,
  isPull,
  keyOf,
  kindOfTask,
  sanitizeBranchName,
} from "../shared/helpers";
import {
  createIssueRpc,
  giteaViewSettings,
  mergeRpc,
  repoFactsRpc,
  reviewRpc,
  setStateRpc,
  type MergeStyle,
  type PullFacts,
  type RepoFacts,
  type ReviewEvent,
  type Target,
  type Task,
} from "../shared/protocol";
import { errorText, giteaKeys, unwrapResult } from "./api";
import {
  ActionButton,
  checkSummary,
  ErrorBanner,
  fontSizes,
  SearchablePickerModal,
  shortenPath,
  toneColor,
  WarningBanner,
} from "./ui-parts";

type Theme = PluginHostProps["theme"];

export const STYLE_TEXT: Record<MergeStyle, string> = {
  merge: "Create merge commit",
  squash: "Squash and merge",
  rebase: "Rebase and fast-forward",
  "rebase-merge": "Rebase and create merge commit",
  "fast-forward-only": "Fast-forward only",
};

export function NewIssueModal({
  theme,
  host,
  open,
  onOpenChange,
  repos,
  defaultRepo,
  onCreated,
}: {
  theme: Theme;
  host: PluginHostProps["host"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  repos: string[];
  defaultRepo: string | null;
  onCreated: (target: Target) => void;
}) {
  const fs = fontSizes(theme);
  const toast = useToast();
  const queryClient = useQueryClient();
  const createIssue = useRpc(createIssueRpc);
  const fetchRepoFacts = useRpc(repoFactsRpc);

  const [repo, setRepo] = useState(defaultRepo ?? "");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [labels, setLabels] = useState<string[]>([]);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [picker, setPicker] = useState<"repo" | "labels" | "assignees" | null>(null);

  const [wasOpen, setWasOpen] = useState(false);
  if (open && !wasOpen) {
    setWasOpen(true);
    setRepo(defaultRepo ?? repos[0] ?? "");
    setTitle("");
    setBody("");
    setLabels([]);
    setAssignees([]);
    setError(null);
  } else if (!open && wasOpen) {
    setWasOpen(false);
  }

  const factsQuery = useQuery({
    queryKey: giteaKeys.repoFacts(host.id, repo),
    queryFn: async () => unwrapResult(await fetchRepoFacts({ repo })),
    enabled: open && Boolean(repo),
    staleTime: 5 * 60 * 1000,
  });

  const mutation = useMutation({
    mutationFn: async () => {
      if (!repo) throw new Error("请选择 repo。");
      if (!title.trim()) throw new Error("请输入标题。");
      const ids = (factsQuery.data?.labels ?? [])
        .filter((l) => labels.includes(l.name))
        .map((l) => l.id);
      return unwrapResult(
        await createIssue({
          repo,
          title,
          body,
          labels: ids,
          assignees,
        }),
      );
    },
    onSuccess: async (target) => {
      await queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "tasks"] });
      toast.show(`已创建 #${target.number}`, { variant: "success" });
      onCreated(target);
      onOpenChange(false);
    },
    onError: (err) => setError(errorText(err)),
  });

  return (
    <>
      <Modal title="新建 Issue" open={open} onOpenChange={onOpenChange}>
        <Modal.Content style={{ backgroundColor: theme.colors.surface1 }}>
          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
              Repo
            </Text>
            <ActionButton
              theme={theme}
              icon="FolderGit2"
              afterIcon="ChevronDown"
              label={repo || "选择 repo"}
              onPress={() => setPicker("repo")}
              style={{ justifyContent: "space-between" }}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
              标题
            </Text>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="Issue 标题"
              placeholderTextColor={theme.colors.foregroundMuted}
              maxLength={255}
              style={{
                backgroundColor: theme.colors.surface2,
                color: theme.colors.foreground,
                borderColor: theme.colors.border,
                borderWidth: 1,
                borderRadius: 7,
                paddingHorizontal: 10,
                paddingVertical: 9,
                fontSize: fs.base,
              }}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
              说明（支持 Markdown）
            </Text>
            <TextInput
              value={body}
              onChangeText={setBody}
              placeholder="描述问题、复现步骤或期望行为…"
              placeholderTextColor={theme.colors.foregroundMuted}
              multiline
              textAlignVertical="top"
              style={{
                minHeight: 130,
                backgroundColor: theme.colors.surface2,
                color: theme.colors.foreground,
                borderColor: theme.colors.border,
                borderWidth: 1,
                borderRadius: 7,
                paddingHorizontal: 10,
                paddingVertical: 9,
                fontSize: fs.base,
              }}
            />
          </View>

          <View style={{ flexDirection: "row", gap: 10 }}>
            <ActionButton
              theme={theme}
              icon="Tag"
              label={labels.length > 0 ? labels.join("、") : "Labels"}
              disabled={!factsQuery.data}
              onPress={() => setPicker("labels")}
              style={{ flex: 1 }}
            />
            <ActionButton
              theme={theme}
              icon="Users"
              label={assignees.length > 0 ? assignees.join("、") : "Assignees"}
              disabled={!factsQuery.data}
              onPress={() => setPicker("assignees")}
              style={{ flex: 1 }}
            />
          </View>

          {error ? <ErrorBanner theme={theme} message={error} /> : null}

          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, paddingTop: 6 }}>
            <ActionButton theme={theme} label="取消" onPress={() => onOpenChange(false)} />
            <ActionButton
              theme={theme}
              label="创建 Issue"
              variant="primary"
              loading={mutation.isPending}
              onPress={() => {
                setError(null);
                mutation.mutate();
              }}
            />
          </View>
        </Modal.Content>
      </Modal>

      <SearchablePickerModal
        theme={theme}
        title="选择 repo"
        modalIcon="FolderGit2"
        itemIcon="FolderGit2"
        open={picker === "repo"}
        onOpenChange={(next) => !next && setPicker(null)}
        options={repos.map((name) => ({ value: name, label: name }))}
        selected={repo ? [repo] : []}
        placeholder="搜索 repo"
        onConfirm={([next]) => {
          setRepo(next ?? "");
          setLabels([]);
          setAssignees([]);
        }}
      />

      <SearchablePickerModal
        theme={theme}
        title="选择 Labels"
        modalIcon="Tag"
        open={picker === "labels"}
        onOpenChange={(next) => !next && setPicker(null)}
        options={(factsQuery.data?.labels ?? []).map((l) => ({
          value: l.name,
          label: l.name,
          dotColor: l.color,
        }))}
        selected={labels}
        many
        placeholder="搜索 Label"
        onConfirm={setLabels}
      />

      <SearchablePickerModal
        theme={theme}
        title="选择 Assignees"
        modalIcon="Users"
        itemIcon="User"
        open={picker === "assignees"}
        onOpenChange={(next) => !next && setPicker(null)}
        options={(factsQuery.data?.people ?? []).map((u) => ({
          value: u.login,
          label: u.login,
          hint: u.name,
        }))}
        selected={assignees}
        many
        placeholder="搜索成员"
        onConfirm={setAssignees}
      />
    </>
  );
}

export function ReviewModal({
  theme,
  open,
  onOpenChange,
  task,
  facts,
  onSubmitted,
}: {
  theme: Theme;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: Task;
  facts: PullFacts;
  onSubmitted: () => void;
}) {
  const fs = fontSizes(theme);
  const toast = useToast();
  const review = useRpc(reviewRpc);
  const [event, setEvent] = useState<ReviewEvent>("COMMENT");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [wasOpen, setWasOpen] = useState(false);
  if (open && !wasOpen) {
    setWasOpen(true);
    setEvent("COMMENT");
    setBody("");
    setError(null);
  } else if (!open && wasOpen) {
    setWasOpen(false);
  }

  const mutation = useMutation({
    mutationFn: async () =>
      unwrapResult(
        await review({
          repo: task.repo,
          number: task.number,
          event,
          body,
          sha: facts.sha,
        }),
      ),
    onSuccess: () => {
      toast.show("已提交 Review", { variant: "success" });
      onSubmitted();
      onOpenChange(false);
    },
    onError: (err) => setError(errorText(err)),
  });

  const choices: [ReviewEvent, string, string][] = [
    ["COMMENT", "Comment", "仅留下意见。"],
    ["APPROVED", "Approve", "同意 merge 这些变更。"],
    ["REQUEST_CHANGES", "Request changes", "Merge 前必须先处理。"],
  ];

  return (
    <Modal title={`Review ${keyOf(task)}`} open={open} onOpenChange={onOpenChange}>
      <Modal.Content style={{ backgroundColor: theme.colors.surface1 }}>
        <View style={{ gap: 6 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
            意见（支持 Markdown）
          </Text>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder="输入 Review 意见…"
            placeholderTextColor={theme.colors.foregroundMuted}
            multiline
            textAlignVertical="top"
            style={{
              minHeight: 110,
              backgroundColor: theme.colors.surface2,
              color: theme.colors.foreground,
              borderColor: theme.colors.border,
              borderWidth: 1,
              borderRadius: 7,
              paddingHorizontal: 10,
              paddingVertical: 9,
              fontSize: fs.base,
            }}
          />
        </View>

        <View style={{ gap: 8 }}>
          {choices.map(([value, label, desc]) => {
            const active = event === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                onPress={() => setEvent(value)}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  padding: 10,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: active ? theme.colors.accent : theme.colors.border,
                  backgroundColor: active ? theme.colors.surface2 : theme.colors.surface0,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Icon
                  name={active ? "CircleCheck" : "CircleMinus"}
                  size={16}
                  color={active ? theme.colors.accent : theme.colors.foregroundMuted}
                />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.colors.foreground, fontSize: fs.base, fontWeight: "600" }}>
                    {label}
                  </Text>
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>{desc}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        {error ? <ErrorBanner theme={theme} message={error} /> : null}

        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <ActionButton theme={theme} label="取消" onPress={() => onOpenChange(false)} />
          <ActionButton
            theme={theme}
            label="提交 Review"
            variant="primary"
            loading={mutation.isPending}
            onPress={() => {
              setError(null);
              mutation.mutate();
            }}
          />
        </View>
      </Modal.Content>
    </Modal>
  );
}

export function MergeModal({
  theme,
  host,
  open,
  onOpenChange,
  task,
  facts,
  onMerged,
}: {
  theme: Theme;
  host: PluginHostProps["host"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: Task;
  facts: PullFacts;
  onMerged: () => void;
}) {
  const fs = fontSizes(theme);
  const toast = useToast();
  const merge = useRpc(mergeRpc);
  const fetchRepoFacts = useRpc(repoFactsRpc);

  const factsQuery = useQuery({
    queryKey: giteaKeys.repoFacts(host.id, task.repo),
    queryFn: async () => unwrapResult(await fetchRepoFacts({ repo: task.repo })),
    enabled: open,
    staleTime: 5 * 60 * 1000,
  });

  const repoFacts: RepoFacts | undefined = factsQuery.data;
  const [style, setStyle] = useState<MergeStyle>("merge");
  const [deleteBranch, setDeleteBranch] = useState(false);
  const [whenChecksSucceed, setWhenChecksSucceed] = useState(false);
  const [initializedFor, setInitializedFor] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const initKey = open && repoFacts ? `${task.repo}#${task.number}` : "";
  if (initKey && initKey !== initializedFor && repoFacts) {
    setInitializedFor(initKey);
    setStyle(repoFacts.defaultStyle);
    setDeleteBranch(repoFacts.deleteBranch);
    setWhenChecksSucceed(false);
    setError(null);
  } else if (!open && initializedFor) {
    setInitializedFor("");
  }

  const mutation = useMutation({
    mutationFn: async () =>
      unwrapResult(
        await merge({
          repo: task.repo,
          number: task.number,
          style,
          sha: facts.sha,
          deleteBranch,
          whenChecksSucceed,
        }),
      ),
    onSuccess: () => {
      toast.show(whenChecksSucceed ? "已设置 Auto merge" : `已 merge ${keyOf(task)}`, {
        variant: "success",
      });
      onMerged();
      onOpenChange(false);
    },
    onError: (err) => setError(errorText(err)),
  });

  const checks = checkSummary(facts.checks);
  const styles = repoFacts?.mergeStyles ?? [];

  return (
    <Modal title={`Merge ${keyOf(task)}`} open={open} onOpenChange={onOpenChange}>
      <Modal.Content style={{ backgroundColor: theme.colors.surface1 }}>
        <Text style={{ color: theme.colors.foreground, fontSize: fs.base, fontWeight: "600" }}>
          {task.title}
        </Text>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
          {facts.head} → {facts.base}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name={checks.icon} size={15} color={toneColor(theme, checks.tone)} />
          <Text style={{ color: toneColor(theme, checks.tone), fontSize: fs.sm }}>
            Checks：{checks.text}
          </Text>
        </View>

        {repoFacts && !repoFacts.canWrite ? (
          <WarningBanner theme={theme} message="当前账号没有此仓库的写入权限。" />
        ) : null}

        {factsQuery.isLoading ? (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
            正在加载仓库合并策略…
          </Text>
        ) : factsQuery.isError ? (
          <ErrorBanner theme={theme} message={errorText(factsQuery.error)} />
        ) : (
          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
              Merge 方式
            </Text>
            {styles.map((item) => {
              const active = style === item;
              return (
                <Pressable
                  key={item}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  onPress={() => setStyle(item)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    padding: 10,
                    borderRadius: 7,
                    borderWidth: 1,
                    borderColor: active ? theme.colors.accent : theme.colors.border,
                    backgroundColor: active ? theme.colors.surface2 : theme.colors.surface0,
                  }}
                >
                  <Icon
                    name={active ? "CircleCheck" : "CircleMinus"}
                    size={15}
                    color={active ? theme.colors.accent : theme.colors.foregroundMuted}
                  />
                  <Text style={{ color: theme.colors.foreground, fontSize: fs.base }}>
                    {STYLE_TEXT[item]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: whenChecksSucceed }}
          onPress={() => setWhenChecksSucceed((v) => !v)}
          style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}
        >
          <Icon
            name={whenChecksSucceed ? "CircleCheck" : "CircleMinus"}
            size={16}
            color={whenChecksSucceed ? theme.colors.accent : theme.colors.foregroundMuted}
          />
          <Text style={{ color: theme.colors.foreground, fontSize: fs.base }}>
            Auto merge（Checks 通过后自动 merge）
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: deleteBranch }}
          onPress={() => setDeleteBranch((v) => !v)}
          style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}
        >
          <Icon
            name={deleteBranch ? "CircleCheck" : "CircleMinus"}
            size={16}
            color={deleteBranch ? theme.colors.accent : theme.colors.foregroundMuted}
          />
          <Text style={{ color: theme.colors.foreground, fontSize: fs.base }}>
            Merge 后删除源 branch
          </Text>
        </Pressable>

        {error ? <ErrorBanner theme={theme} message={error} /> : null}

        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <ActionButton theme={theme} label="取消" onPress={() => onOpenChange(false)} />
          <ActionButton
            theme={theme}
            label={whenChecksSucceed ? "Checks 通过后 merge" : "确认 Merge"}
            icon="GitMerge"
            variant="primary"
            disabled={!repoFacts?.canWrite || styles.length === 0}
            loading={mutation.isPending}
            onPress={() => {
              setError(null);
              mutation.mutate();
            }}
          />
        </View>
      </Modal.Content>
    </Modal>
  );
}

export function ConfirmStateModal({
  theme,
  open,
  onOpenChange,
  task,
  targetState,
  onChanged,
}: {
  theme: Theme;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: Task;
  targetState: "open" | "closed";
  onChanged: () => void;
}) {
  const fs = fontSizes(theme);
  const toast = useToast();
  const setState = useRpc(setStateRpc);
  const [error, setError] = useState<string | null>(null);
  const verb = targetState === "closed" ? "Close" : "Reopen";

  const mutation = useMutation({
    mutationFn: async () =>
      unwrapResult(
        await setState({
          kind: isPull(task) ? "pulls" : "issues",
          repo: task.repo,
          number: task.number,
          state: targetState,
        }),
      ),
    onSuccess: () => {
      toast.show(`已 ${verb.toLowerCase()} ${keyOf(task)}`, { variant: "success" });
      onChanged();
      onOpenChange(false);
    },
    onError: (err) => setError(errorText(err)),
  });

  return (
    <Modal title={`${verb} ${keyOf(task)}？`} open={open} onOpenChange={onOpenChange}>
      <Modal.Content style={{ backgroundColor: theme.colors.surface1 }}>
        <Text style={{ color: theme.colors.foreground, fontSize: fs.base }}>{task.title}</Text>
        {error ? <ErrorBanner theme={theme} message={error} /> : null}
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <ActionButton theme={theme} label="取消" onPress={() => onOpenChange(false)} />
          <ActionButton
            theme={theme}
            label={verb}
            variant={targetState === "closed" ? "danger" : "primary"}
            loading={mutation.isPending}
            onPress={() => {
              setError(null);
              mutation.mutate();
            }}
          />
        </View>
      </Modal.Content>
    </Modal>
  );
}

interface ProviderOption {
  value: string;
  label: string;
  badge?: string;
}

function pathBasename(path: string | null | undefined): string {
  if (!path) return "";
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] ?? "";
}

export function StartAgentModal({
  theme,
  host,
  navigation,
  open,
  onOpenChange,
  task,
}: {
  theme: PluginSurfaceProps["theme"];
  host: PluginSurfaceProps["host"];
  navigation?: PluginSurfaceProps["navigation"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: Task;
}) {
  const fs = fontSizes(theme);
  const toast = useToast();
  const hosts = useHosts();
  const viewSettings = useSettings(giteaViewSettings);

  const onlineHosts = useMemo(
    () => hosts.filter((entry) => entry.status === "online"),
    [hosts],
  );

  const [selectedHostId, setSelectedHostId] = useState(host.id);
  const [mode, setMode] = useState<"workspace" | "worktree">("workspace");
  const [workspaceId, setWorkspaceId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [branch, setBranch] = useState("");
  const [provider, setProvider] = useState("");
  const [customProvider, setCustomProvider] = useState("");
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [picker, setPicker] = useState<"host" | "workspace" | "project" | "provider" | null>(null);

  const [initKey, setInitKey] = useState("");
  const currentKey = open ? `${task.repo}#${task.number}` : "";
  if (currentKey && currentKey !== initKey) {
    setInitKey(currentKey);
    const saved = viewSettings.status === "ready" ? viewSettings.values : null;
    const defaultHost =
      saved?.lastHostId && onlineHosts.some((h) => h.serverId === saved.lastHostId)
        ? saved.lastHostId
        : onlineHosts.some((h) => h.serverId === host.id)
          ? host.id
          : onlineHosts[0]?.serverId ?? host.id;
    setSelectedHostId(defaultHost);
    setPrompt(defaultAgentPrompt(task));
    setBranch(sanitizeBranchName(kindOfTask(task), task.number, task.title));
    setProvider(saved?.lastProvider ?? "");
    setCustomProvider("");
    setWorkspaceId("");
    setProjectId("");
    setError(null);
  } else if (!open && initKey) {
    setInitKey("");
  }

  const targetDataQuery = useQuery({
    queryKey: ["gitea-paseo-targets", selectedHostId],
    enabled: open && Boolean(selectedHostId),
    queryFn: async () => {
      const client = getPaseoClient(selectedHostId);
      const [wsRes, projRes, availRes, snapRes] = await Promise.all([
        client.workspaces.list(),
        client.projects.list(),
        client.providers.listAvailable().catch(() => ({ providers: [] as { provider: string; available: boolean }[] })),
        client.providers.snapshot().catch(() => ({ entries: [] as { provider: string; status: string; enabled?: boolean; label?: string; models?: { id: string; label: string; isDefault?: boolean; isSelectable?: boolean }[] }[] })),
      ]);

      const workspaces = wsRes.entries.filter((ws) => !ws.background);
      const gitProjects = projRes.projects.filter((p) => p.projectKind === "git");
      const availSet = new Set(
        availRes.providers.filter((p) => p.available).map((p) => p.provider),
      );
      const providerOptions: ProviderOption[] = [];
      for (const entry of snapRes.entries) {
        if (entry.enabled === false) continue;
        if (availSet.size > 0 && !availSet.has(entry.provider)) continue;
        const models = (entry.models ?? []).filter((m) => m.isSelectable !== false);
        const label = entry.label ?? entry.provider;
        if (models.length === 0) {
          providerOptions.push({ value: entry.provider, label });
        } else {
          const ordered = [...models].sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
          for (const model of ordered.slice(0, 20)) {
            providerOptions.push({
              value: `${entry.provider}/${model.id}`,
              label: `${label} · ${model.label}`,
              badge: model.isDefault ? "默认" : undefined,
            });
          }
        }
      }
      if (providerOptions.length === 0) {
        for (const p of availRes.providers) {
          if (p.available) providerOptions.push({ value: p.provider, label: p.provider });
        }
      }
      return { workspaces, gitProjects, providerOptions };
    },
  });

  const workspaces = targetDataQuery.data?.workspaces ?? [];
  const gitProjects = targetDataQuery.data?.gitProjects ?? [];
  const providerOptions = targetDataQuery.data?.providerOptions ?? [];

  const repoLeaf = (task.repo.split("/")[1] ?? task.repo).toLowerCase();
  const matchesProject = (p: (typeof gitProjects)[number]) => {
    const names = [
      p.projectDisplayName,
      p.projectCustomName ?? "",
      pathBasename(p.projectRootPath),
    ].map((s) => s.toLowerCase());
    return Boolean(repoLeaf) && names.includes(repoLeaf);
  };
  const matchesWorkspace = (w: (typeof workspaces)[number]) => {
    const names = [
      w.projectDisplayName ?? "",
      pathBasename(w.workspaceDirectory),
    ].map((s) => s.toLowerCase());
    return Boolean(repoLeaf) && names.includes(repoLeaf);
  };

  const sortedWorkspaces = [...workspaces].sort(
    (a, b) => Number(matchesWorkspace(b)) - Number(matchesWorkspace(a)),
  );
  const sortedProjects = [...gitProjects].sort(
    (a, b) => Number(matchesProject(b)) - Number(matchesProject(a)),
  );

  const activeWorkspaceId =
    workspaceId && sortedWorkspaces.some((w) => w.id === workspaceId)
      ? workspaceId
      : sortedWorkspaces[0]?.id ?? "";
  const activeProjectId =
    projectId && sortedProjects.some((p) => p.projectId === projectId)
      ? projectId
      : sortedProjects[0]?.projectId ?? "";
  const activeProvider =
    customProvider.trim() ||
    (provider && providerOptions.some((p) => p.value === provider)
      ? provider
      : provider || providerOptions[0]?.value || "");

  const selectedHostLabel =
    hosts.find((h) => h.serverId === selectedHostId)?.label ?? selectedHostId;
  const selectedWorkspace = sortedWorkspaces.find((w) => w.id === activeWorkspaceId);
  const selectedProject = sortedProjects.find((p) => p.projectId === activeProjectId);
  const selectedProviderOption = providerOptions.find((p) => p.value === activeProvider);

  const launchMutation = useMutation({
    mutationFn: async () => {
      if (!prompt.trim()) throw new Error("请输入给 Agent 的指示。");
      if (!activeProvider) throw new Error("请选择或输入 Agent Provider（如 codex）。");
      const client = getPaseoClient(selectedHostId);
      const kind = kindOfTask(task);
      const title = `${keyOf(task)} ${task.title}`;
      const metadata = {
        "gitea.repo": task.repo,
        "gitea.number": task.number,
        "gitea.kind": kind,
        "gitea.url": task.url,
        issues: [task.url],
      };

      let targetWorkspaceId: string;
      if (mode === "workspace") {
        if (!selectedWorkspace) throw new Error("请选择现有工作区。");
        targetWorkspaceId = selectedWorkspace.id;
        const wsHandle = client.workspaces.ref(selectedWorkspace.id);
        await wsHandle.setMetadata(metadata).catch(() => undefined);
        const agent = await wsHandle.agents.create({
          config: { provider: activeProvider },
          title,
          prompt: prompt.trim(),
        });
        return { agentId: agent.id, workspaceId: targetWorkspaceId };
      } else {
        if (!selectedProject) throw new Error("请选择要创建 Worktree 的 Git 项目。");
        const safeBranch =
          branch.trim() || sanitizeBranchName(kind, task.number, task.title);
        const wsHandle = await client.workspaces.create({
          title,
          metadata,
          source: {
            kind: "worktree",
            cwd: selectedProject.projectRootPath,
            projectId: selectedProject.projectId,
            action: "branch-off",
            branchName: safeBranch,
          },
        });
        targetWorkspaceId = wsHandle.id;
        const agent = await wsHandle.agents.create({
          config: { provider: activeProvider },
          title,
          prompt: prompt.trim(),
        });
        return { agentId: agent.id, workspaceId: targetWorkspaceId };
      }
    },
    onSuccess: async ({ agentId }) => {
      if (viewSettings.status === "ready") {
        await viewSettings.save(
          {
            ...viewSettings.values,
            lastHostId: selectedHostId,
            lastTargetKey:
              mode === "workspace" ? `ws:${activeWorkspaceId}` : `proj:${activeProjectId}`,
            lastProvider: activeProvider,
          },
          viewSettings.revision,
        );
      }
      toast.show("已启动 Agent", { variant: "success" });
      onOpenChange(false);
      navigation?.openAgent({
        agentId,
        serverId: selectedHostId,
        ...(navigation.supportsFocusHost ? { focusHost: true } : {}),
      });
    },
    onError: (err) => setError(errorText(err)),
  });

  return (
    <>
      <Modal title={`开始处理 ${keyOf(task)}`} open={open} onOpenChange={onOpenChange}>
        <Modal.Content style={{ backgroundColor: theme.colors.surface1 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
            直接通过 Paseo SDK 在目标宿主机创建 Agent 并跳转至对话页面。
          </Text>

          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
              宿主机
            </Text>
            <ActionButton
              theme={theme}
              icon="Server"
              afterIcon="ChevronDown"
              label={selectedHostLabel || "选择宿主机"}
              onPress={() => setPicker("host")}
              style={{ justifyContent: "space-between" }}
            />
          </View>

          <View style={{ flexDirection: "row", gap: 8 }}>
            <ActionButton
              theme={theme}
              label="现有工作区"
              variant={mode === "workspace" ? "primary" : "outline"}
              onPress={() => setMode("workspace")}
              style={{ flex: 1 }}
            />
            <ActionButton
              theme={theme}
              label="新建 Worktree"
              icon="GitBranch"
              variant={mode === "worktree" ? "primary" : "outline"}
              onPress={() => setMode("worktree")}
              style={{ flex: 1 }}
            />
          </View>

          {targetDataQuery.isLoading ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
              正在读取工作区、项目与可用 Provider…
            </Text>
          ) : targetDataQuery.isError ? (
            <ErrorBanner theme={theme} message={errorText(targetDataQuery.error)} />
          ) : mode === "workspace" ? (
            <View style={{ gap: 6 }}>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
                目标工作区
              </Text>
              <ActionButton
                theme={theme}
                icon="FolderGit2"
                afterIcon="ChevronDown"
                label={
                  selectedWorkspace
                    ? selectedWorkspace.title ||
                      selectedWorkspace.name ||
                      selectedWorkspace.projectDisplayName ||
                      selectedWorkspace.id
                    : "无可用工作区"
                }
                disabled={workspaces.length === 0}
                onPress={() => setPicker("workspace")}
                style={{ justifyContent: "space-between" }}
              />
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <View style={{ gap: 6 }}>
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
                  Git 项目
                </Text>
                <ActionButton
                  theme={theme}
                  icon="FolderGit2"
                  afterIcon="ChevronDown"
                  label={
                    selectedProject
                      ? selectedProject.projectCustomName || selectedProject.projectDisplayName
                      : "无可用 Git 项目"
                  }
                  disabled={gitProjects.length === 0}
                  onPress={() => setPicker("project")}
                  style={{ justifyContent: "space-between" }}
                />
              </View>
              <View style={{ gap: 6 }}>
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
                  新分支名
                </Text>
                <TextInput
                  value={branch}
                  onChangeText={setBranch}
                  placeholder="pr-42-fix"
                  placeholderTextColor={theme.colors.foregroundMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={{
                    backgroundColor: theme.colors.surface2,
                    color: theme.colors.foreground,
                    borderColor: theme.colors.border,
                    borderWidth: 1,
                    borderRadius: 7,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    fontSize: fs.base,
                  }}
                />
              </View>
            </View>
          )}

          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
              Provider / Model
            </Text>
            {providerOptions.length > 0 ? (
              <ActionButton
                theme={theme}
                icon="Bot"
                afterIcon="ChevronDown"
                label={selectedProviderOption?.label ?? (activeProvider || "选择 Provider")}
                onPress={() => setPicker("provider")}
                style={{ justifyContent: "space-between" }}
              />
            ) : (
              <TextInput
                value={customProvider}
                onChangeText={setCustomProvider}
                placeholder="例如 codex/gpt-5.4 或 antigravity"
                placeholderTextColor={theme.colors.foregroundMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={{
                  backgroundColor: theme.colors.surface2,
                  color: theme.colors.foreground,
                  borderColor: theme.colors.border,
                  borderWidth: 1,
                  borderRadius: 7,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  fontSize: fs.base,
                }}
              />
            )}
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
              指示
            </Text>
            <TextInput
              value={prompt}
              onChangeText={setPrompt}
              multiline
              textAlignVertical="top"
              style={{
                minHeight: 130,
                backgroundColor: theme.colors.surface2,
                color: theme.colors.foreground,
                borderColor: theme.colors.border,
                borderWidth: 1,
                borderRadius: 7,
                paddingHorizontal: 10,
                paddingVertical: 9,
                fontSize: fs.base,
              }}
            />
          </View>

          {error ? <ErrorBanner theme={theme} message={error} /> : null}

          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
            <ActionButton theme={theme} label="取消" onPress={() => onOpenChange(false)} />
            <ActionButton
              theme={theme}
              label="启动 Agent"
              icon="ArrowRight"
              variant="primary"
              loading={launchMutation.isPending}
              disabled={onlineHosts.length === 0 || targetDataQuery.isLoading}
              onPress={() => {
                setError(null);
                launchMutation.mutate();
              }}
            />
          </View>
        </Modal.Content>
      </Modal>

      <SearchablePickerModal
        theme={theme}
        title="选择宿主机"
        modalIcon="Server"
        itemIcon="Server"
        open={picker === "host"}
        onOpenChange={(next) => !next && setPicker(null)}
        options={onlineHosts.map((h) => ({ value: h.serverId, label: h.label }))}
        selected={[selectedHostId]}
        placeholder="搜索宿主机"
        onConfirm={([next]) => {
          if (next) {
            setSelectedHostId(next);
            setWorkspaceId("");
            setProjectId("");
          }
        }}
      />

      <SearchablePickerModal
        theme={theme}
        title="选择工作区"
        modalIcon="FolderGit2"
        itemIcon="FolderGit2"
        open={picker === "workspace"}
        onOpenChange={(next) => !next && setPicker(null)}
        options={sortedWorkspaces.map((ws) => ({
          value: ws.id,
          label: ws.title || ws.name || ws.projectDisplayName || ws.id,
          hint: ws.branch
            ? `${ws.branch}${ws.workspaceDirectory ? ` · ${shortenPath(ws.workspaceDirectory)}` : ""}`
            : ws.workspaceDirectory
              ? shortenPath(ws.workspaceDirectory)
              : undefined,
          badge: matchesWorkspace(ws) ? "匹配仓库" : undefined,
        }))}
        selected={activeWorkspaceId ? [activeWorkspaceId] : []}
        placeholder="搜索工作区"
        onConfirm={([next]) => next && setWorkspaceId(next)}
      />

      <SearchablePickerModal
        theme={theme}
        title="选择 Git 项目"
        modalIcon="GitBranch"
        itemIcon="FolderGit2"
        open={picker === "project"}
        onOpenChange={(next) => !next && setPicker(null)}
        options={sortedProjects.map((p) => ({
          value: p.projectId,
          label: p.projectCustomName || p.projectDisplayName,
          hint: shortenPath(p.projectRootPath),
          badge: matchesProject(p) ? "匹配仓库" : undefined,
        }))}
        selected={activeProjectId ? [activeProjectId] : []}
        placeholder="搜索项目"
        onConfirm={([next]) => next && setProjectId(next)}
      />

      <SearchablePickerModal
        theme={theme}
        title="选择 Provider / Model"
        modalIcon="Bot"
        itemIcon="Bot"
        open={picker === "provider"}
        onOpenChange={(next) => !next && setPicker(null)}
        options={providerOptions}
        selected={activeProvider ? [activeProvider] : []}
        placeholder="搜索 Provider 或模型"
        onConfirm={([next]) => {
          if (next) {
            setProvider(next);
            setCustomProvider("");
          }
        }}
      />
    </>
  );
}
