import {
  openExternalUrl,
  useActionHandler,
  useActionScope,
  useRpc,
  useSettings,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import {
  copyText,
  Icon,
  Modal,
  ScrollView,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View, type TextInput as NativeTextInput } from "react-native";
import { isPull, keyOf, toneOf } from "../shared/helpers";
import {
  accountRpc,
  detectRepoRpc,
  giteaHostSettings,
  giteaViewSettings,
  pullFactsRpc,
  reposRpc,
  taskRpc,
  tasksRpc,
  type Filters,
  type Kind,
  type PullFacts,
  type Task,
} from "../shared/protocol";
import { blank, formatQuery, pageNumbers, parseQuery, PEOPLE } from "../shared/query";
import { errorText, giteaKeys, pullFactsQueue, unwrapResult } from "./api";
import { MergeModal, NewIssueModal, StartAgentModal } from "./action-modals";
import { BoardsView } from "./boards-view";
import { DetailView, type DetailTab } from "./detail-view";
import { FilterModal } from "./filter-modal";
import { GITEA_ICON } from "./icons";
import { NoAccountView } from "./no-account-view";
import {
  ActionButton,
  AvatarStack,
  checkSummary,
  EmptyState,
  ErrorBanner,
  fontSizes,
  LabelChip,
  mergeSummary,
  relativeTime,
  reviewSummary,
  SearchablePickerModal,
  SkeletonList,
  StateBadge,
  stateIconName,
  stateToneColor,
  toneColor,
  UserAvatar,
  WarningBanner,
} from "./ui-parts";

type PageKind = "pulls" | "issues" | "projects";

const STATES: [Filters["state"], string][] = [
  ["open", "Open"],
  ["closed", "Closed"],
  ["merged", "Merged"],
  ["all", "任何"],
];

function activeFiltersOf(filters: Filters): { label: string; drop: Partial<Filters> }[] {
  const named: Record<keyof typeof PEOPLE, string> = {
    author: "Author",
    assignee: "Assignee",
    reviewer: "Review requested",
    reviewedBy: "Reviewed by",
    mentions: "Mentions",
  };
  return [
    ...(filters.state !== "open"
      ? [
          {
            label: `状态：${STATES.find(([state]) => state === filters.state)?.[1] ?? filters.state}`,
            drop: { state: "open" } as Partial<Filters>,
          },
        ]
      : []),
    ...(filters.draft !== null
      ? [{ label: filters.draft ? "只看 Draft" : "不含 Draft", drop: { draft: null } }]
      : []),
    ...(Object.keys(PEOPLE) as (keyof typeof PEOPLE)[])
      .filter((slot) => filters[slot])
      .map((slot) => ({
        label: `${named[slot]}：${filters[slot] === "@me" ? "我" : filters[slot]}`,
        drop: { [slot]: null },
      })),
    ...filters.labels.map((label) => ({
      label: `Label：${label}`,
      drop: { labels: filters.labels.filter((other) => other !== label) },
    })),
  ];
}

function TaskRow({
  theme,
  host,
  compact,
  task,
  showRepo,
  onOpen,
  onStart,
  onMore,
  onMerge,
}: {
  theme: PluginSurfaceProps["theme"];
  host: PluginSurfaceProps["host"];
  compact: boolean;
  task: Task;
  showRepo: boolean;
  onOpen: (tab?: DetailTab) => void;
  onStart: () => void;
  onMore: () => void;
  onMerge: (facts: PullFacts) => void;
}) {
  const fs = fontSizes(theme);
  const fetchPullFacts = useRpc(pullFactsRpc);
  const pull = isPull(task);
  const tone = toneOf(task);
  const color = stateToneColor(theme, tone);

  const factsQuery = useQuery({
    queryKey: giteaKeys.pullFacts(host.id, task.repo, task.number, task.updatedAt),
    queryFn: () =>
      pullFactsQueue(async () =>
        unwrapResult(await fetchPullFacts({ repo: task.repo, number: task.number })),
      ),
    enabled: pull,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const facts = factsQuery.data;
  const review = facts ? reviewSummary(facts.reviewers) : null;
  const checks = facts ? checkSummary(facts.checks) : null;
  const merge = facts ? mergeSummary(task, facts) : null;

  if (compact) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => onOpen("talk")}
        style={({ pressed }) => ({
          padding: 12,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
          gap: 8,
          opacity: pressed ? 0.82 : 1,
        })}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name={stateIconName(task)} size={14} color={color} />
          <Text style={{ color, fontSize: fs.sm, fontWeight: "600" }}>#{task.number}</Text>
          {showRepo ? (
            <Text
              numberOfLines={1}
              style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: fs.sm }}
            >
              {task.repo}
            </Text>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
            {relativeTime(task.updatedAt)}
          </Text>
        </View>

        <Text
          numberOfLines={2}
          style={{ color: theme.colors.foreground, fontSize: fs.base, fontWeight: "600" }}
        >
          {task.title}
        </Text>

        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <UserAvatar theme={theme} hostId={host.id} user={task.author} size={16} />
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
            {task.author.login}
          </Text>
          {task.draft ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>Draft</Text>
          ) : null}
          {facts ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
              <Text style={{ color: theme.colors.statusSuccess }}>+{facts.additions}</Text>{" "}
              <Text style={{ color: theme.colors.statusDanger }}>−{facts.deletions}</Text>
            </Text>
          ) : null}
          {task.labels.slice(0, 3).map((label) => (
            <LabelChip key={label.name} theme={theme} label={label} />
          ))}
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          {pull && checks ? (
            <Pressable
              onPress={() => onOpen("checks")}
              style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
            >
              <Icon name={checks.icon} size={13} color={toneColor(theme, checks.tone)} />
              <Text style={{ color: toneColor(theme, checks.tone), fontSize: fs.sm }}>
                {checks.text}
              </Text>
            </Pressable>
          ) : null}
          {pull && review && facts && facts.reviewers.length > 0 ? (
            <Text style={{ color: toneColor(theme, review.tone), fontSize: fs.sm }}>
              {review.text}
            </Text>
          ) : null}
          {pull && merge && facts ? (
            <Pressable
              onPress={() => (merge.ready ? onMerge(facts) : onOpen("talk"))}
              style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
            >
              <Icon name="GitMerge" size={13} color={toneColor(theme, merge.tone)} />
              <Text style={{ color: toneColor(theme, merge.tone), fontSize: fs.sm, fontWeight: "600" }}>
                {merge.text}
              </Text>
            </Pressable>
          ) : null}
          {!pull ? <AvatarStack theme={theme} hostId={host.id} users={task.assignees} size={18} /> : null}
          <View style={{ flex: 1 }} />
          <ActionButton theme={theme} label="开始" afterIcon="ArrowRight" size="sm" onPress={onStart} />
          <ActionButton
            theme={theme}
            icon="Ellipsis"
            variant="ghost"
            size="sm"
            accessibilityLabel="更多操作"
            onPress={onMore}
          />
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => onOpen("talk")}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        backgroundColor: pressed ? theme.colors.surface2 : theme.colors.surface1,
      })}
    >
      {/* ID */}
      <View style={{ width: 68, flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Icon name={stateIconName(task)} size={13} color={color} />
        <Text numberOfLines={1} style={{ color, fontSize: fs.sm, fontWeight: "600" }}>
          #{task.number}
        </Text>
      </View>

      {/* Title / Context */}
      <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text
            numberOfLines={1}
            style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: fs.base, fontWeight: "600" }}
          >
            {task.title}
          </Text>
          {tone === "merged" || tone === "closed" ? <StateBadge theme={theme} task={task} /> : null}
          {showRepo ? (
            <Text
              numberOfLines={1}
              style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, flexShrink: 1 }}
            >
              {task.repo}
            </Text>
          ) : null}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <UserAvatar theme={theme} hostId={host.id} user={task.author} size={15} />
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
            {task.author.login}
          </Text>
          {task.draft ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>Draft</Text>
          ) : null}
          {facts ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
              <Text style={{ color: theme.colors.statusSuccess }}>+{facts.additions}</Text>{" "}
              <Text style={{ color: theme.colors.statusDanger }}>−{facts.deletions}</Text>
            </Text>
          ) : null}
          {task.labels.slice(0, 3).map((label) => (
            <LabelChip key={label.name} theme={theme} label={label} />
          ))}
          {task.labels.length > 3 ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
              +{task.labels.length - 3}
            </Text>
          ) : null}
          {task.comments > 0 ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
              <Icon name="MessageSquare" size={12} color={theme.colors.foregroundMuted} />
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                {task.comments}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {pull ? (
        <>
          <View style={{ width: 136, gap: 2 }}>
            {facts ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <AvatarStack
                  theme={theme}
                  hostId={host.id}
                  users={facts.reviewers.map((r) => r.user)}
                  size={18}
                />
                {review ? (
                  <Text
                    numberOfLines={1}
                    style={{ flex: 1, color: toneColor(theme, review.tone), fontSize: fs.sm }}
                  >
                    {review.text}
                  </Text>
                ) : null}
              </View>
            ) : factsQuery.isError ? (
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>—</Text>
            ) : (
              <View
                style={{
                  height: 10,
                  width: 72,
                  borderRadius: 4,
                  backgroundColor: theme.colors.surface2,
                }}
              />
            )}
          </View>

          <View style={{ width: 104 }}>
            {checks ? (
              <Pressable
                onPress={() => onOpen("checks")}
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Icon name={checks.icon} size={13} color={toneColor(theme, checks.tone)} />
                <Text numberOfLines={1} style={{ color: toneColor(theme, checks.tone), fontSize: fs.sm }}>
                  {checks.text}
                </Text>
              </Pressable>
            ) : factsQuery.isError ? (
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>—</Text>
            ) : (
              <View
                style={{
                  height: 10,
                  width: 60,
                  borderRadius: 4,
                  backgroundColor: theme.colors.surface2,
                }}
              />
            )}
          </View>

          <View style={{ width: 108 }}>
            {merge && facts ? (
              <Pressable
                onPress={() => (merge.ready ? onMerge(facts) : onOpen("talk"))}
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Icon name="GitMerge" size={13} color={toneColor(theme, merge.tone)} />
                <Text numberOfLines={1} style={{ color: toneColor(theme, merge.tone), fontSize: fs.sm, fontWeight: "500" }}>
                  {merge.text}
                </Text>
              </Pressable>
            ) : factsQuery.isError ? (
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>—</Text>
            ) : (
              <View
                style={{
                  height: 10,
                  width: 64,
                  borderRadius: 4,
                  backgroundColor: theme.colors.surface2,
                }}
              />
            )}
          </View>
        </>
      ) : (
        <>
          <View style={{ width: 110 }}>
            {task.assignees.length > 0 ? (
              <AvatarStack theme={theme} hostId={host.id} users={task.assignees} size={18} />
            ) : (
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>—</Text>
            )}
          </View>
          <View style={{ width: 88 }}>
            <StateBadge theme={theme} task={task} />
          </View>
        </>
      )}

      {/* Updated */}
      <Text
        numberOfLines={1}
        style={{ width: 72, color: theme.colors.foregroundMuted, fontSize: fs.sm }}
      >
        {relativeTime(task.updatedAt)}
      </Text>

      {/* Actions */}
      <View style={{ width: 92, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4 }}>
        <ActionButton theme={theme} label="开始" size="sm" onPress={onStart} />
        <ActionButton
          theme={theme}
          icon="Ellipsis"
          variant="ghost"
          size="sm"
          accessibilityLabel="更多操作"
          onPress={onMore}
        />
      </View>
    </Pressable>
  );
}

export interface GiteaLaunchParams {
  repo?: string;
  kind?: string;
  number?: string;
  q?: string;
}

export function GiteaApp({
  theme,
  host,
  layout,
  navigation,
  params,
  workspaceCwd,
}: PluginSurfaceProps & {
  params?: GiteaLaunchParams;
  workspaceCwd?: string | null;
}) {
  const fs = fontSizes(theme);
  const toast = useToast();
  const queryClient = useQueryClient();
  const viewSettings = useSettings(giteaViewSettings);
  const hostSettings = useSettings(giteaHostSettings);

  const fetchAccount = useRpc(accountRpc);
  const detectRepo = useRpc(detectRepoRpc);
  const fetchRepos = useRpc(reposRpc);
  const fetchTasks = useRpc(tasksRpc);
  const fetchTaskDetail = useRpc(taskRpc);

  const [pageKind, setPageKind] = useState<PageKind>("pulls");
  const [repo, setRepo] = useState<string | null>(null);
  const [panelRepoOverride, setPanelRepoOverride] = useState<string | null | undefined>(undefined);
  const [pullQuery, setPullQuery] = useState("is:pr is:open");
  const [issueQuery, setIssueQuery] = useState("is:issue is:open");
  const [boardId, setBoardId] = useState<number | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [prefsHydrated, setPrefsHydrated] = useState(false);

  const [searchDraft, setSearchDraft] = useState("is:pr is:open");
  const searchRef = useRef<NativeTextInput>(null);
  const [selectedTask, setSelectedTask] = useState<{ task: Task; tab: DetailTab } | null>(null);
  const [repoPickerOpen, setRepoPickerOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [newIssueOpen, setNewIssueOpen] = useState(false);
  const [startTask, setStartTask] = useState<Task | null>(null);
  const [moreTask, setMoreTask] = useState<Task | null>(null);
  const [mergeTarget, setMergeTarget] = useState<{ task: Task; facts: PullFacts } | null>(null);
  const [lastParamKey, setLastParamKey] = useState("");

  // Hydrate persisted device view preferences once ready
  useEffect(() => {
    if (prefsHydrated || viewSettings.status === "loading") return;
    setPrefsHydrated(true);
    if (viewSettings.status === "ready") {
      setPageKind(viewSettings.values.page);
      setRepo(viewSettings.values.repo);
      setPullQuery(viewSettings.values.pullQuery);
      setIssueQuery(viewSettings.values.issueQuery);
      setBoardId(viewSettings.values.boardId);
      setSearchDraft(
        viewSettings.values.page === "issues"
          ? viewSettings.values.issueQuery
          : viewSettings.values.pullQuery,
      );
    }
  }, [prefsHydrated, viewSettings]);

  const persistView = (patch: Partial<{
    page: PageKind;
    repo: string | null;
    pullQuery: string;
    issueQuery: string;
    boardId: number | null;
  }>) => {
    if (patch.page !== undefined) setPageKind(patch.page);
    if (patch.repo !== undefined) setRepo(patch.repo);
    if (patch.pullQuery !== undefined) setPullQuery(patch.pullQuery);
    if (patch.issueQuery !== undefined) setIssueQuery(patch.issueQuery);
    if (patch.boardId !== undefined) setBoardId(patch.boardId);
    if (viewSettings.status === "ready") {
      void viewSettings.save({ ...viewSettings.values, ...patch }, viewSettings.revision);
    }
  };

  const accountQuery = useQuery({
    queryKey: giteaKeys.account(host.id),
    queryFn: async () => unwrapResult(await fetchAccount({})),
  });

  const accountStatus = accountQuery.data ?? null;
  const account = accountStatus?.active ?? null;
  const logins = accountStatus?.logins ?? [];

  const detectRepoQuery = useQuery({
    queryKey: ["gitea", host.id, "detectRepo", workspaceCwd ?? ""],
    queryFn: async () => unwrapResult(await detectRepo({ cwd: workspaceCwd! })),
    enabled: Boolean(account && workspaceCwd),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const effectiveRepo = workspaceCwd
    ? panelRepoOverride !== undefined
      ? panelRepoOverride
      : (detectRepoQuery.data?.repo ?? repo)
    : repo;

  // Handle screen launch params (e.g., from /gitea owner/repo#12 or ComposerPill)
  const paramKey = params
    ? `${params.repo ?? ""}|${params.kind ?? ""}|${params.number ?? ""}|${params.q ?? ""}`
    : "";
  useEffect(() => {
    if (!account || !paramKey || paramKey === lastParamKey) return;
    setLastParamKey(paramKey);
    if (params?.q) {
      setSelectedTask(null);
      setPullQuery(params.q);
      setSearchDraft(params.q);
      setPageKind("pulls");
      setPageNum(1);
      return;
    }
    const targetRepo = params?.repo;
    const targetNumber = params?.number ? Number(params.number) : NaN;
    if (targetRepo && Number.isSafeInteger(targetNumber) && targetNumber > 0) {
      const targetKind: Kind = params?.kind === "issues" ? "issues" : "pulls";
      void fetchTaskDetail({ kind: targetKind, repo: targetRepo, number: targetNumber })
        .then(unwrapResult)
        .then((detail) => setSelectedTask({ task: detail.task, tab: "talk" }))
        .catch((err) => toast.error(errorText(err)));
    }
  }, [account, paramKey, lastParamKey, params, fetchTaskDetail, toast]);

  const reposQuery = useQuery({
    queryKey: giteaKeys.repos(host.id),
    queryFn: async () => unwrapResult(await fetchRepos({})),
    enabled: Boolean(account),
    staleTime: 5 * 60 * 1000,
  });

  const activeKind: Kind = pageKind === "issues" ? "issues" : "pulls";
  const activeQueryString = activeKind === "issues" ? issueQuery : pullQuery;

  const filters = useMemo<Filters>(() => {
    const parsed = parseQuery(activeQueryString, activeKind);
    return { ...parsed, repo: parsed.repo ?? effectiveRepo };
  }, [activeQueryString, activeKind, effectiveRepo]);

  const tasksQuery = useQuery({
    queryKey: giteaKeys.tasks(host.id, filters, pageNum),
    queryFn: async () => unwrapResult(await fetchTasks({ filters, page: pageNum })),
    enabled: Boolean(account) && pageKind !== "projects",
  });

  // Debounce search typing into active query
  useEffect(() => {
    if (searchDraft.trim() === activeQueryString.trim()) return;
    const timer = setTimeout(() => {
      setPageNum(1);
      if (activeKind === "issues") persistView({ issueQuery: searchDraft.trim() });
      else persistView({ pullQuery: searchDraft.trim() });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchDraft]);

  // Action scope for Mod+F shortcut
  const listScope = useActionScope("gitea-list", { active: !selectedTask && pageKind !== "projects" });
  useActionHandler(
    "search.focus",
    () => {
      searchRef.current?.focus();
    },
    { scope: listScope },
  );

  const handleSelectLogin = async (nextName: string) => {
    if (hostSettings.status !== "ready") return;
    const ok = await hostSettings.save(
      { ...hostSettings.values, selectedLogin: nextName },
      hostSettings.revision,
    );
    if (ok) {
      setSelectedTask(null);
      await queryClient.invalidateQueries({ queryKey: ["gitea", host.id] });
      toast.show("已切换 Gitea 登录", { variant: "success" });
    } else {
      toast.error(hostSettings.saveError ?? "切换失败");
    }
  };

  const setQueryString = (next: string) => {
    setSearchDraft(next);
    setPageNum(1);
    if (activeKind === "issues") persistView({ issueQuery: next });
    else persistView({ pullQuery: next });
  };

  const applyFilterPatch = (patch: Partial<Filters>) => {
    const parsed = parseQuery(activeQueryString, activeKind);
    setQueryString(formatQuery({ ...parsed, ...patch }));
  };

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "pullFacts"] }),
      queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "repoFacts"] }),
      queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "tasks"] }),
      reposQuery.refetch(),
    ]);
  };

  if (accountQuery.isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.surface0, padding: 16 }}>
        <SkeletonList theme={theme} rows={6} />
      </View>
    );
  }

  if (!account) {
    return (
      <NoAccountView
        theme={theme}
        host={host}
        layout={layout}
        checkedPaths={accountStatus?.checkedPaths ?? []}
        initialError={accountQuery.isError ? errorText(accountQuery.error) : null}
        refreshing={accountQuery.isFetching}
        onRefresh={() => void accountQuery.refetch()}
      />
    );
  }

  if (selectedTask) {
    return (
      <DetailView
        theme={theme}
        host={host}
        layout={layout}
        navigation={navigation}
        initialTask={selectedTask.task}
        initialTab={selectedTask.tab}
        onBack={() => setSelectedTask(null)}
        onChanged={() => {
          void queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "pullFacts"] });
          void queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "tasks"] });
        }}
      />
    );
  }

  const repos = reposQuery.data ?? [];
  const activeBadges = pageKind === "projects" ? [] : activeFiltersOf(parseQuery(activeQueryString, activeKind));
  const taskPage = tasksQuery.data;
  const totalPages = taskPage ? Math.max(1, Math.ceil(taskPage.total / taskPage.pageSize)) : 1;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      {/* Header Band */}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: layout.compact ? 12 : 18,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
          backgroundColor: theme.colors.surface1,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon icon={GITEA_ICON} size={18} />
          <Text style={{ color: theme.colors.foreground, fontSize: fs.lg, fontWeight: "700" }}>
            Gitea
          </Text>
        </View>

        <ActionButton
          theme={theme}
          icon="FolderGit2"
          afterIcon="ChevronDown"
          label={effectiveRepo ?? "全部 repo"}
          size="sm"
          onPress={() => setRepoPickerOpen(true)}
          style={{ maxWidth: 220 }}
        />

        <ActionButton
          theme={theme}
          icon="ExternalLink"
          variant="ghost"
          size="sm"
          accessibilityLabel="在浏览器中打开 Gitea"
          onPress={() => void openExternalUrl(effectiveRepo ? `${account.url}/${effectiveRepo}` : account.url)}
        />

        <View style={{ flex: 1 }} />

        <ActionButton
          theme={theme}
          icon="Settings"
          variant="ghost"
          size="sm"
          accessibilityLabel="账号与设置"
          onPress={() => setAccountMenuOpen(true)}
        />
        <ActionButton
          theme={theme}
          icon="RefreshCw"
          variant="ghost"
          size="sm"
          accessibilityLabel="刷新"
          loading={tasksQuery.isFetching}
          onPress={() => void refreshAll()}
        />
        <ActionButton
          theme={theme}
          icon="Plus"
          label="新建"
          variant="primary"
          size="sm"
          onPress={() => setNewIssueOpen(true)}
        />
      </View>

      {/* Toolbar Band */}
      <View
        style={{
          flexDirection: layout.compact ? "column" : "row",
          alignItems: layout.compact ? "stretch" : "center",
          gap: 10,
          paddingHorizontal: layout.compact ? 12 : 18,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
          backgroundColor: theme.colors.surface0,
        }}
      >
        <ScrollView horizontal style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6 }}>
          {(
            [
              ["pulls", "Pull requests", "GitPullRequest"],
              ["issues", "Issues", "CircleDot"],
              ["projects", "Projects", "ListChecks"],
            ] as const
          ).map(([id, label, icon]) => {
            const active = pageKind === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  persistView({ page: id });
                  setPageNum(1);
                  if (id === "issues") setSearchDraft(issueQuery);
                  else if (id === "pulls") setSearchDraft(pullQuery);
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 7,
                  backgroundColor: active ? theme.colors.surface2 : "transparent",
                }}
              >
                <Icon
                  name={icon}
                  size={14}
                  color={active ? theme.colors.foreground : theme.colors.foregroundMuted}
                />
                <Text
                  style={{
                    color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                    fontSize: fs.sm,
                    fontWeight: active ? "600" : "400",
                  }}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {pageKind !== "projects" ? (
          <View style={{ flex: layout.compact ? undefined : 1, flexDirection: "row", alignItems: "center", gap: 8, justifyContent: "flex-end" }}>
            <ActionButton
              theme={theme}
              icon="ListFilter"
              label={activeBadges.length > 0 ? `筛选 (${activeBadges.length})` : "筛选条件"}
              size="sm"
              onPress={() => setFilterOpen(true)}
            />
            <View
              style={{
                flex: 1,
                maxWidth: layout.compact ? undefined : 340,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                backgroundColor: theme.colors.surface2,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: 7,
                paddingHorizontal: 8,
                minHeight: 30,
              }}
            >
              <Icon name="Search" size={14} color={theme.colors.foregroundMuted} />
              <TextInput
                ref={searchRef}
                value={searchDraft}
                onChangeText={setSearchDraft}
                placeholder="is:pr is:open 搜索…"
                placeholderTextColor={theme.colors.foregroundMuted}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                onSubmitEditing={() => setQueryString(searchDraft.trim())}
                style={{
                  flex: 1,
                  color: theme.colors.foreground,
                  fontSize: fs.sm,
                  paddingVertical: 4,
                }}
              />
              {searchDraft ? (
                <Pressable
                  accessibilityLabel="清除搜索"
                  onPress={() => setQueryString(formatQuery({ ...blank(activeKind), state: "open" }))}
                >
                  <Icon name="X" size={13} color={theme.colors.foregroundMuted} />
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>

      {/* Active Filter Pills */}
      {activeBadges.length > 0 ? (
        <ScrollView
          horizontal
          style={{
            flexGrow: 0,
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.border,
            backgroundColor: theme.colors.surface0,
          }}
          contentContainerStyle={{
            paddingHorizontal: layout.compact ? 12 : 18,
            paddingVertical: 8,
            gap: 6,
            alignItems: "center",
          }}
        >
          {activeBadges.map((badge) => (
            <Pressable
              key={badge.label}
              accessibilityRole="button"
              accessibilityLabel={`移除 ${badge.label}`}
              onPress={() => applyFilterPatch(badge.drop)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: 999,
                backgroundColor: theme.colors.surface2,
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            >
              <Text style={{ color: theme.colors.foreground, fontSize: fs.sm - 1 }}>{badge.label}</Text>
              <Icon name="X" size={11} color={theme.colors.foregroundMuted} />
            </Pressable>
          ))}
          <ActionButton
            theme={theme}
            label="清除全部"
            variant="ghost"
            size="sm"
            onPress={() => setQueryString(formatQuery({ ...blank(activeKind), state: "open" }))}
          />
        </ScrollView>
      ) : null}

      {/* Content */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding: layout.compact ? 12 : 18,
          gap: 10,
          flexGrow: pageKind === "projects" ? 1 : undefined,
        }}
      >
        {pageKind === "projects" ? (
          <BoardsView
            theme={theme}
            host={host}
            repo={effectiveRepo}
            selectedBoardId={boardId}
            onSelectBoard={(id) => persistView({ boardId: id })}
            onOpenTask={(task) => setSelectedTask({ task, tab: "talk" })}
          />
        ) : (
          <>
            {taskPage?.partial ? (
              <WarningBanner
                theme={theme}
                message="Gitea 不支持这个筛选组合，因此只检查了最前面的 500 项。请选择 repo 或缩小范围。"
              />
            ) : null}

            {tasksQuery.isLoading ? (
              <SkeletonList theme={theme} rows={8} />
            ) : tasksQuery.isError ? (
              <ErrorBanner
                theme={theme}
                message={errorText(tasksQuery.error)}
                onRetry={() => void tasksQuery.refetch()}
              />
            ) : !taskPage || taskPage.items.length === 0 ? (
              <EmptyState
                theme={theme}
                icon="Inbox"
                title={pageKind === "pulls" ? "没有匹配的 PR" : "没有匹配的 Issue"}
                description="请调整筛选条件或搜索内容。"
              />
            ) : layout.compact ? (
              <View style={{ gap: 8 }}>
                {taskPage.items.map((task) => (
                  <TaskRow
                    key={keyOf(task)}
                    theme={theme}
                    host={host}
                    compact
                    task={task}
                    showRepo={!effectiveRepo}
                    onOpen={(tab = "talk") => setSelectedTask({ task, tab })}
                    onStart={() => setStartTask(task)}
                    onMore={() => setMoreTask(task)}
                    onMerge={(facts) => setMergeTarget({ task, facts })}
                  />
                ))}
              </View>
            ) : (
              <View
                style={{
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface1,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderBottomWidth: 1,
                    borderBottomColor: theme.colors.border,
                    backgroundColor: theme.colors.surface2,
                  }}
                >
                  <Text style={{ width: 68, color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
                    ID
                  </Text>
                  <Text style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
                    标题 / 上下文
                  </Text>
                  {pageKind === "pulls" ? (
                    <>
                      <Text style={{ width: 136, color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
                        Reviewers
                      </Text>
                      <Text style={{ width: 104, color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
                        Checks
                      </Text>
                      <Text style={{ width: 108, color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
                        Merge
                      </Text>
                    </>
                  ) : (
                    <>
                      <Text style={{ width: 110, color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
                        Assignees
                      </Text>
                      <Text style={{ width: 88, color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
                        状态
                      </Text>
                    </>
                  )}
                  <Text style={{ width: 72, color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
                    已更新
                  </Text>
                  <View style={{ width: 92 }} />
                </View>

                {taskPage.items.map((task) => (
                  <TaskRow
                    key={keyOf(task)}
                    theme={theme}
                    host={host}
                    compact={false}
                    task={task}
                    showRepo={!effectiveRepo}
                    onOpen={(tab = "talk") => setSelectedTask({ task, tab })}
                    onStart={() => setStartTask(task)}
                    onMore={() => setMoreTask(task)}
                    onMerge={(facts) => setMergeTarget({ task, facts })}
                  />
                ))}
              </View>
            )}

            {/* Pagination */}
            {taskPage && taskPage.items.length > 0 ? (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  paddingTop: 6,
                }}
              >
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                  共 {taskPage.total} 项
                </Text>
                {totalPages > 1 ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <ActionButton
                      theme={theme}
                      icon="ChevronLeft"
                      label={layout.compact ? undefined : "上一页"}
                      variant="ghost"
                      size="sm"
                      disabled={pageNum <= 1}
                      onPress={() => setPageNum((p) => Math.max(1, p - 1))}
                    />
                    {pageNumbers(pageNum, totalPages).map((entry, idx) =>
                      entry === null ? (
                        <Text
                          key={`gap-${idx}`}
                          style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, paddingHorizontal: 4 }}
                        >
                          …
                        </Text>
                      ) : (
                        <ActionButton
                          key={entry}
                          theme={theme}
                          label={String(entry)}
                          variant={entry === pageNum ? "primary" : "ghost"}
                          size="sm"
                          onPress={() => setPageNum(entry)}
                        />
                      ),
                    )}
                    <ActionButton
                      theme={theme}
                      label={layout.compact ? undefined : "下一页"}
                      afterIcon="ChevronRight"
                      variant="ghost"
                      size="sm"
                      disabled={pageNum >= totalPages}
                      onPress={() => setPageNum((p) => Math.min(totalPages, p + 1))}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      {/* Modals */}
      <SearchablePickerModal
        theme={theme}
        title="选择 repo"
        modalIcon="FolderGit2"
        itemIcon="FolderGit2"
        open={repoPickerOpen}
        onOpenChange={setRepoPickerOpen}
        options={[{ value: "", label: "全部 repo" }, ...repos.map((name) => ({ value: name, label: name }))]}
        selected={[effectiveRepo ?? ""]}
        placeholder="搜索 repo"
        onConfirm={([picked]) => {
          const next = picked || null;
          if (workspaceCwd) {
            setPanelRepoOverride(next);
          } else {
            persistView({ repo: next, boardId: null });
          }
          setPageNum(1);
        }}
      />

      <FilterModal
        theme={theme}
        host={host}
        open={filterOpen}
        onOpenChange={setFilterOpen}
        kind={activeKind}
        repo={effectiveRepo}
        query={activeQueryString}
        onApply={setQueryString}
      />

      <NewIssueModal
        theme={theme}
        host={host}
        open={newIssueOpen}
        onOpenChange={setNewIssueOpen}
        repos={repos}
        defaultRepo={effectiveRepo}
        onCreated={() => {
          if (pageKind === "issues") void tasksQuery.refetch();
        }}
      />

      <Modal title="账号与外观" open={accountMenuOpen} onOpenChange={setAccountMenuOpen}>
        <Modal.Content style={{ backgroundColor: theme.colors.surface1 }}>
          <View style={{ gap: 4 }}>
            <Text style={{ color: theme.colors.foreground, fontSize: fs.base, fontWeight: "600" }}>
              {account.login}
            </Text>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
              {account.url}
            </Text>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
              {account.source === "tea" ? "自动识别自 tea CLI" : "自动识别自环境变量"}
            </Text>
          </View>

          {logins.length > 1 ? (
            <View style={{ gap: 6 }}>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
                切换已检测到的登录
              </Text>
              {logins.map((entry) => {
                const active = entry.name === account.name && entry.url === account.url;
                return (
                  <ActionButton
                    key={`${entry.name}:${entry.url}`}
                    theme={theme}
                    icon={active ? "Check" : "Server"}
                    label={`${entry.login || entry.name} @ ${entry.url}`}
                    variant={active ? "primary" : "outline"}
                    onPress={() => {
                      setAccountMenuOpen(false);
                      void handleSelectLogin(entry.name);
                    }}
                  />
                );
              })}
            </View>
          ) : null}

          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
            外观主题可在 Paseo 的 Settings → Appearance 中切换“Gitea Light”或“Gitea Dark”。
          </Text>
          <ActionButton
            theme={theme}
            icon="ExternalLink"
            label="在浏览器打开 Gitea"
            onPress={() => {
              setAccountMenuOpen(false);
              void openExternalUrl(account.url);
            }}
          />
          <ActionButton
            theme={theme}
            icon="RefreshCw"
            label="重新检测登录"
            onPress={() => {
              setAccountMenuOpen(false);
              void queryClient.invalidateQueries({ queryKey: ["gitea", host.id] });
            }}
          />
        </Modal.Content>
      </Modal>

      {moreTask ? (
        <Modal title={keyOf(moreTask)} open={true} onOpenChange={(next) => !next && setMoreTask(null)}>
          <Modal.Content style={{ backgroundColor: theme.colors.surface1 }}>
            <Text style={{ color: theme.colors.foreground, fontSize: fs.base, fontWeight: "600" }}>
              {moreTask.title}
            </Text>
            <ActionButton
              theme={theme}
              icon="ExternalLink"
              label="在浏览器中打开"
              onPress={() => {
                const url = moreTask.url;
                setMoreTask(null);
                void openExternalUrl(url);
              }}
            />
            <ActionButton
              theme={theme}
              icon="Copy"
              label="复制链接"
              onPress={async () => {
                const url = moreTask.url;
                setMoreTask(null);
                try {
                  await copyText(url);
                  toast.show("已复制链接", { variant: "success" });
                } catch {
                  toast.error(`无法复制。网址：${url}`);
                }
              }}
            />
          </Modal.Content>
        </Modal>
      ) : null}

      {startTask ? (
        <StartAgentModal
          theme={theme}
          host={host}
          navigation={navigation}
          open={true}
          onOpenChange={(next) => !next && setStartTask(null)}
          task={startTask}
        />
      ) : null}

      {mergeTarget ? (
        <MergeModal
          theme={theme}
          host={host}
          open={true}
          onOpenChange={(next) => !next && setMergeTarget(null)}
          task={mergeTarget.task}
          facts={mergeTarget.facts}
          onMerged={() => void refreshAll()}
        />
      ) : null}
    </View>
  );
}
