import {
  openExternalUrl,
  useActionHandler,
  useActionScope,
  usePaseo,
  useRpc,
  useSettings,
  useWorkspace,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import {
  copyText,
  Icon,
  Modal,
  ScrollView,
  Shortcut,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View, type TextInput as NativeTextInput } from "react-native";
import { isLookupBranch, isPull, keyOf, TONE_TEXT, toneOf } from "../shared/helpers";
import {
  accountRpc,
  detectRepoRpc,
  giteaHostSettings,
  giteaViewSettings,
  pullByBranchRpc,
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
import { NewIssueModal, StartAgentModal } from "./action-modals";
import { errorText, giteaKeys, pullByBranchQueue, pullFactsQueue, unwrapResult } from "./api";
import { BoardsView } from "./boards-view";
import { hairline, hoverFill, isHovered, pressedFill, RADIUS, softToneColors } from "./design";
import { DetailView, type DetailTab } from "./detail-view";
import { FilterModal } from "./filter-modal";
import { NoAccountView } from "./no-account-view";
import {
  ActionButton,
  AvatarStack,
  checkSummary,
  EmptyState,
  ErrorBanner,
  fontSizes,
  LabelDot,
  LiveWorkspacePill,
  reviewSummary,
  SearchablePickerModal,
  shortRelativeTime,
  SkeletonList,
  stateIconName,
  stateToneColor,
  StatusPill,
  toneColor,
  WarningBanner,
} from "./ui-parts";

type PageKind = "pulls" | "issues" | "projects";

interface TriagePreset {
  id: string;
  label: string;
  patch: Partial<Filters>;
}

const NOBODY: Pick<Filters, "author" | "assignee" | "reviewer" | "reviewedBy" | "mentions"> = {
  author: null,
  assignee: null,
  reviewer: null,
  reviewedBy: null,
  mentions: null,
};

const PR_PRESETS: TriagePreset[] = [
  { id: "open", label: "进行中", patch: { state: "open", draft: null, ...NOBODY } },
  {
    id: "review-me",
    label: "待审",
    patch: { state: "open", draft: null, ...NOBODY, reviewer: "@me" },
  },
  { id: "mine", label: "我的", patch: { state: "open", draft: null, ...NOBODY, author: "@me" } },
  { id: "merged", label: "已合并", patch: { state: "merged", draft: null, ...NOBODY } },
  { id: "all", label: "全部", patch: { state: "all", draft: null, ...NOBODY } },
];

const ISSUE_PRESETS: TriagePreset[] = [
  { id: "open", label: "进行中", patch: { state: "open", draft: null, ...NOBODY } },
  {
    id: "assigned",
    label: "指派我",
    patch: { state: "open", draft: null, ...NOBODY, assignee: "@me" },
  },
  { id: "mine", label: "我的", patch: { state: "open", draft: null, ...NOBODY, author: "@me" } },
  { id: "closed", label: "已关闭", patch: { state: "closed", draft: null, ...NOBODY } },
  { id: "all", label: "全部", patch: { state: "all", draft: null, ...NOBODY } },
];

function isPresetActive(filters: Filters, preset: TriagePreset): boolean {
  const keys = Object.keys(preset.patch) as (keyof Filters)[];
  return keys.every((k) => filters[k] === preset.patch[k]);
}

function extraFiltersOf(filters: Filters): { label: string; drop: Partial<Filters> }[] {
  const named: Record<keyof typeof PEOPLE, string> = {
    author: "作者",
    assignee: "负责人",
    reviewer: "待审",
    reviewedBy: "已审",
    mentions: "提及",
  };
  const items: { label: string; drop: Partial<Filters> }[] = [];
  if (filters.state === "closed" && filters.kind === "pulls") {
    items.push({ label: "已关闭", drop: { state: "open" } });
  }
  if (filters.draft !== null) {
    items.push({
      label: filters.draft ? "仅 Draft" : "不含 Draft",
      drop: { draft: null },
    });
  }
  for (const slot of Object.keys(PEOPLE) as (keyof typeof PEOPLE)[]) {
    const val = filters[slot];
    if (val && val !== "@me") {
      items.push({ label: `${named[slot]}:${val}`, drop: { [slot]: null } });
    }
  }
  if (filters.kind === "pulls" && filters.assignee === "@me") {
    items.push({ label: "指派我", drop: { assignee: null } });
  }
  if (filters.reviewedBy === "@me") {
    items.push({ label: "已审", drop: { reviewedBy: null } });
  }
  if (filters.mentions === "@me") {
    items.push({ label: "提到我", drop: { mentions: null } });
  }
  for (const label of filters.labels) {
    items.push({
      label,
      drop: { labels: filters.labels.filter((other) => other !== label) },
    });
  }
  return items;
}

function shortRepoName(repo: string): string {
  return repo.includes("/") ? repo.split("/")[1] : repo;
}

function pathBasename(path: string | null | undefined): string {
  if (!path) return "";
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] ?? "";
}

function readMetaLink(metadata: Readonly<Record<string, unknown>> | null | undefined): {
  repo: string;
  number: number;
  kind: Kind;
} | null {
  if (!metadata || typeof metadata !== "object") return null;
  const repo = metadata["gitea.repo"];
  const num = metadata["gitea.number"];
  const kind = metadata["gitea.kind"];
  if (typeof repo !== "string" || typeof num !== "number" || !Number.isFinite(num)) {
    return null;
  }
  return {
    repo,
    number: num,
    kind: kind === "issues" ? "issues" : "pulls",
  };
}

function CurrentWorkspaceLinkBanner({
  theme,
  workspaceId,
  branchPull,
  effectiveRepo,
  onOpenLink,
  onOpenTask,
}: {
  theme: PluginSurfaceProps["theme"];
  workspaceId: string;
  branchPull: Task | null;
  effectiveRepo: string | null;
  onOpenLink: (link: { repo: string; number: number; kind: Kind }) => void;
  onOpenTask: (task: Task) => void;
}) {
  const fs = fontSizes(theme);
  const encoded = useWorkspace(workspaceId, (ws) => {
    const link = readMetaLink(ws.metadata);
    return link ? `${link.kind}|${link.repo}|${link.number}` : null;
  });

  const metaLink = useMemo(() => {
    if (!encoded) return null;
    const [kind, repo, numStr] = encoded.split("|");
    return {
      kind: (kind === "issues" ? "issues" : "pulls") as Kind,
      repo,
      number: Number(numStr),
    };
  }, [encoded]);

  if (!metaLink && !branchPull) return null;

  const isSameAsBranchPull = Boolean(
    metaLink &&
      branchPull &&
      metaLink.repo === branchPull.repo &&
      metaLink.number === branchPull.number,
  );

  const rowStyle = (state: { pressed: boolean; hovered?: boolean }) => ({
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: hairline(theme),
    backgroundColor: state.pressed
      ? pressedFill(theme)
      : isHovered(state)
        ? theme.colors.surface2
        : theme.colors.surface1,
  });

  const renderBranchPullRow = (prefix: string) => {
    if (!branchPull) return null;
    const tone = toneOf(branchPull);
    const repoPrefix = effectiveRepo === branchPull.repo ? "" : shortRepoName(branchPull.repo);
    return (
      <Pressable
        key="branch-pull"
        accessibilityRole="button"
        onPress={() => onOpenTask(branchPull)}
        style={rowStyle}
      >
        <Icon name={stateIconName(branchPull)} size={13} color={stateToneColor(theme, tone)} />
        <Text
          numberOfLines={1}
          style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: fs.sm - 1 }}
        >
          {prefix}{" "}
          <Text
            style={{ color: theme.colors.foreground, fontWeight: "500", fontFamily: "monospace" }}
          >
            {repoPrefix}#{branchPull.number}
          </Text>{" "}
          <Text style={{ color: theme.colors.foregroundMuted }}>· {branchPull.title}</Text>
        </Text>
        {tone !== "open" ? (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm - 1 }}>
            {TONE_TEXT[tone]}
          </Text>
        ) : null}
        <Icon name="ChevronRight" size={13} color={theme.colors.foregroundMuted} />
      </Pressable>
    );
  };

  return (
    <View style={{ gap: 6, marginHorizontal: 8, marginTop: 8 }}>
      {isSameAsBranchPull
        ? renderBranchPullRow("已关联")
        : (
          <>
            {renderBranchPullRow("当前分支")}
            {metaLink ? (
              <Pressable
                key="meta-link"
                accessibilityRole="button"
                onPress={() => onOpenLink(metaLink)}
                style={rowStyle}
              >
                <Icon
                  name={metaLink.kind === "issues" ? "CircleDot" : "GitPullRequest"}
                  size={13}
                  color={theme.colors.foregroundMuted}
                />
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: fs.sm - 1 }}
                >
                  已关联{" "}
                  <Text
                    style={{
                      color: theme.colors.foreground,
                      fontWeight: "500",
                      fontFamily: "monospace",
                    }}
                  >
                    {shortRepoName(metaLink.repo)}#{metaLink.number}
                  </Text>
                </Text>
                <Icon name="ChevronRight" size={13} color={theme.colors.foregroundMuted} />
              </Pressable>
            ) : null}
          </>
        )}
    </View>
  );
}

function TaskFeedItem({
  theme,
  host,
  navigation,
  task,
  showRepo,
  isSplit,
  isNarrow,
  selected,
  linkedWorkspaceId,
  findLinkedWorkspace,
  onOpen,
  onStart,
}: {
  theme: PluginSurfaceProps["theme"];
  host: PluginSurfaceProps["host"];
  navigation?: PluginSurfaceProps["navigation"];
  task: Task;
  showRepo: boolean;
  isSplit: boolean;
  isNarrow: boolean;
  selected: boolean;
  linkedWorkspaceId: string | null;
  findLinkedWorkspace: (task: Task, headBranch?: string) => string | null;
  onOpen: (tab?: DetailTab) => void;
  onStart: (facts: PullFacts | null) => void;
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

  const facts = factsQuery.data ?? null;
  const review = facts ? reviewSummary(facts.reviewers) : null;
  const checks = facts ? checkSummary(facts.checks) : null;
  const resolvedWsId = linkedWorkspaceId ?? (facts ? findLinkedWorkspace(task, facts.head) : null);
  const maxLabels = isSplit ? 1 : 2;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => onOpen("talk")}
      style={(state) => ({
        paddingHorizontal: 10,
        paddingVertical: 9,
        borderRadius: RADIUS.sm,
        backgroundColor: selected
          ? theme.colors.surface2
          : state.pressed
            ? pressedFill(theme)
            : isHovered(state)
              ? hoverFill(theme)
              : "transparent",
        gap: 4,
      })}
    >
      {(state) => {
        const hovered = isHovered(state);
        return (
          <>
            {/* Line 1: state icon · title · checks icon · compact time */}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
              <Icon name={stateIconName(task)} size={14} color={color} />
              <Text
                numberOfLines={1}
                style={{
                  flex: 1,
                  color: theme.colors.foreground,
                  fontSize: fs.base - 0.5,
                  fontWeight: selected ? "500" : "400",
                }}
              >
                {task.title}
              </Text>
              {pull && checks && !checks.empty ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Checks：${checks.text}`}
                  onPress={(e) => {
                    e.stopPropagation();
                    onOpen("checks");
                  }}
                  hitSlop={4}
                >
                  <Icon name={checks.icon} size={12} color={toneColor(theme, checks.tone)} />
                </Pressable>
              ) : null}
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: fs.sm - 1,
                }}
              >
                {shortRelativeTime(task.updatedAt)}
              </Text>
            </View>

            {/* Line 2: #id · repo · author · comments · label dots | ws / avatars / hover Sparkles */}
            <View
              style={{
                paddingLeft: 21,
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                minHeight: 20,
              }}
            >
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: fs.sm - 1,
                  fontFamily: "monospace",
                }}
              >
                #{task.number}
              </Text>
              {showRepo ? (
                <>
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm - 1 }}>·</Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: fs.sm - 1,
                      flexShrink: 1,
                    }}
                  >
                    {shortRepoName(task.repo)}
                  </Text>
                </>
              ) : null}
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm - 1 }}>·</Text>
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: fs.sm - 1,
                  flexShrink: 1,
                }}
              >
                {task.author.login}
              </Text>
              {task.comments > 0 ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 2.5, marginLeft: 2 }}>
                  <Icon name="MessageSquare" size={10} color={theme.colors.foregroundMuted} />
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm - 1 }}>
                    {task.comments}
                  </Text>
                </View>
              ) : null}
              {task.labels.slice(0, maxLabels).map((label) => (
                <LabelDot key={label.name} theme={theme} label={label} />
              ))}

              <View style={{ flex: 1, minWidth: 4 }} />

              {resolvedWsId ? (
                <LiveWorkspacePill
                  theme={theme}
                  hostId={host.id}
                  workspaceId={resolvedWsId}
                  navigation={navigation}
                  subtle
                />
              ) : pull && facts && facts.reviewers.length > 0 ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <AvatarStack
                    theme={theme}
                    hostId={host.id}
                    users={facts.reviewers.slice(0, 2).map((r) => r.user)}
                    size={16}
                  />
                  {review && !review.empty ? (
                    <Icon name={review.icon} size={11} color={toneColor(theme, review.tone)} />
                  ) : null}
                </View>
              ) : !pull && task.assignees.length > 0 ? (
                <AvatarStack
                  theme={theme}
                  hostId={host.id}
                  users={task.assignees.slice(0, 2)}
                  size={16}
                />
              ) : null}

              {hovered || isNarrow ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="交给 Agent 处理"
                  onPress={(e) => {
                    e.stopPropagation();
                    onStart(facts);
                  }}
                  hitSlop={4}
                  style={(btnState) => ({
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: btnState.pressed
                      ? pressedFill(theme)
                      : isHovered(btnState)
                        ? theme.colors.surface1
                        : "transparent",
                  })}
                >
                  <Icon name="Sparkles" size={12} color={theme.colors.foregroundMuted} />
                </Pressable>
              ) : null}
            </View>
          </>
        );
      }}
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
  workspaceId,
  workspaceCwd,
  workspaceBranch,
}: PluginSurfaceProps & {
  params?: GiteaLaunchParams;
  workspaceId?: string | null;
  workspaceCwd?: string | null;
  workspaceBranch?: string | null;
  workspaceName?: string | null;
}) {
  const fs = fontSizes(theme);
  const toast = useToast();
  const paseo = usePaseo();
  const queryClient = useQueryClient();
  const viewSettings = useSettings(giteaViewSettings);
  const hostSettings = useSettings(giteaHostSettings);

  const fetchAccount = useRpc(accountRpc);
  const detectRepo = useRpc(detectRepoRpc);
  const fetchPullByBranch = useRpc(pullByBranchRpc);
  const fetchRepos = useRpc(reposRpc);
  const fetchTasks = useRpc(tasksRpc);
  const fetchTaskDetail = useRpc(taskRpc);

  const [containerWidth, setContainerWidth] = useState(0);
  const [pageKind, setPageKind] = useState<PageKind>("pulls");
  const [repo, setRepo] = useState<string | null>(null);
  const [panelRepoOverride, setPanelRepoOverride] = useState<string | null | undefined>(undefined);
  const [pullQuery, setPullQuery] = useState("is:pr is:open");
  const [issueQuery, setIssueQuery] = useState("is:issue is:open");
  const [boardId, setBoardId] = useState<number | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [prefsHydrated, setPrefsHydrated] = useState(false);

  const [searchText, setSearchText] = useState("");
  const searchRef = useRef<NativeTextInput>(null);
  const [selectedTask, setSelectedTask] = useState<{ task: Task; tab: DetailTab } | null>(null);
  const [detailExpanded, setDetailExpanded] = useState(false);
  const [repoPickerOpen, setRepoPickerOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [newIssueOpen, setNewIssueOpen] = useState(false);
  const [startTarget, setStartTarget] = useState<{ task: Task; facts: PullFacts | null } | null>(
    null,
  );
  const [lastParamKey, setLastParamKey] = useState("");

  const activeKind: Kind = pageKind === "issues" ? "issues" : "pulls";
  const activeQueryString = activeKind === "issues" ? issueQuery : pullQuery;
  const parsedFilters = useMemo(
    () => parseQuery(activeQueryString, activeKind),
    [activeQueryString, activeKind],
  );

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
      const q =
        viewSettings.values.page === "issues"
          ? viewSettings.values.issueQuery
          : viewSettings.values.pullQuery;
      const k: Kind = viewSettings.values.page === "issues" ? "issues" : "pulls";
      setSearchText(parseQuery(q, k).text);
    }
  }, [prefsHydrated, viewSettings]);

  const persistView = (
    patch: Partial<{
      page: PageKind;
      repo: string | null;
      pullQuery: string;
      issueQuery: string;
      boardId: number | null;
    }>,
  ) => {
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

  const lookupBranch = isLookupBranch(workspaceBranch) ? workspaceBranch.trim() : null;
  const branchPullQuery = useQuery({
    queryKey: giteaKeys.pullByBranch(host.id, workspaceCwd ?? "", lookupBranch ?? ""),
    queryFn: async () => {
      const res = await pullByBranchQueue(() =>
        fetchPullByBranch({ cwd: workspaceCwd!, branch: lookupBranch! }),
      );
      return res.ok ? res.value : null;
    },
    enabled: Boolean(account && workspaceCwd && lookupBranch),
    staleTime: 45_000,
    gcTime: 10 * 60_000,
    retry: false,
  });
  const branchPull = branchPullQuery.data ?? null;

  const autoDetectedRepo = detectRepoQuery.data?.repo ?? null;
  const isUsingAutoRepo = Boolean(
    workspaceCwd && panelRepoOverride === undefined && autoDetectedRepo,
  );
  const effectiveRepo = workspaceCwd
    ? panelRepoOverride !== undefined
      ? panelRepoOverride
      : (autoDetectedRepo ?? repo)
    : repo;

  // Live Paseo workspace index (fetched once per host, not per row)
  const workspacesQuery = useQuery({
    queryKey: ["gitea-paseo-ws", host.id],
    queryFn: async () => {
      const res = await paseo.workspaces.list();
      return res.entries.filter((ws) => !ws.background);
    },
    enabled: Boolean(account),
    staleTime: 15_000,
    retry: false,
  });

  const { wsByTaskKey, wsByRepoBranch } = useMemo(() => {
    const byKey = new Map<string, string>();
    const byBranch = new Map<string, string>();
    for (const ws of workspacesQuery.data ?? []) {
      const link = readMetaLink(ws.metadata);
      if (link) {
        const k = `${link.repo}#${link.number}`;
        if (!byKey.has(k)) byKey.set(k, ws.id);
      }
      if (ws.branch) {
        const leaf = (
          ws.projectDisplayName || pathBasename(ws.workspaceDirectory)
        ).toLowerCase();
        if (leaf) {
          const bk = `${leaf}:${ws.branch.toLowerCase()}`;
          if (!byBranch.has(bk)) byBranch.set(bk, ws.id);
        }
      }
    }
    return { wsByTaskKey: byKey, wsByRepoBranch: byBranch };
  }, [workspacesQuery.data]);

  const findLinkedWorkspace = (task: Task, headBranch?: string): string | null => {
    const direct = wsByTaskKey.get(keyOf(task));
    if (direct) return direct;
    if (headBranch) {
      const leaf = shortRepoName(task.repo).toLowerCase();
      return wsByRepoBranch.get(`${leaf}:${headBranch.toLowerCase()}`) ?? null;
    }
    return null;
  };

  // Handle screen launch params (e.g., from /gitea owner/repo#12 or ComposerPill)
  const paramKey = params
    ? `${params.repo ?? ""}|${params.kind ?? ""}|${params.number ?? ""}|${params.q ?? ""}`
    : "";
  useEffect(() => {
    if (!account || !paramKey || paramKey === lastParamKey) return;
    setLastParamKey(paramKey);
    if (params?.q) {
      setSelectedTask(null);
      setDetailExpanded(false);
      setPullQuery(params.q);
      setSearchText(parseQuery(params.q, "pulls").text);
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

  const filters = useMemo<Filters>(() => {
    return { ...parsedFilters, repo: parsedFilters.repo ?? effectiveRepo };
  }, [parsedFilters, effectiveRepo]);

  const tasksQuery = useQuery({
    queryKey: giteaKeys.tasks(host.id, filters, pageNum),
    queryFn: async () => unwrapResult(await fetchTasks({ filters, page: pageNum })),
    enabled: Boolean(account) && pageKind !== "projects",
  });

  const isNarrow = layout.compact || (containerWidth > 0 && containerWidth < 680);
  const isSplit =
    !layout.compact && containerWidth >= 960 && pageKind !== "projects" && !detailExpanded;

  // Auto-select branch PR (when in a workspace panel) or first task in Split View
  const taskPage = tasksQuery.data;
  useEffect(() => {
    if (!isSplit || selectedTask) return;
    if (pageKind === "pulls" && workspaceCwd && lookupBranch) {
      if (branchPullQuery.isLoading) return;
      if (branchPull) {
        setSelectedTask({ task: branchPull, tab: "talk" });
        return;
      }
    }
    if (!taskPage || taskPage.items.length === 0) return;
    setSelectedTask({ task: taskPage.items[0], tab: "talk" });
  }, [
    isSplit,
    selectedTask,
    pageKind,
    workspaceCwd,
    lookupBranch,
    branchPullQuery.isLoading,
    branchPull,
    taskPage,
  ]);

  const setQueryString = (next: string) => {
    setPageNum(1);
    if (activeKind === "issues") persistView({ issueQuery: next });
    else persistView({ pullQuery: next });
  };

  const applyFilterPatch = (patch: Partial<Filters>) => {
    const nextFilters = { ...parsedFilters, ...patch };
    const nextQuery = formatQuery(nextFilters);
    if (patch.text !== undefined) setSearchText(patch.text);
    setQueryString(nextQuery);
  };

  // Debounce free-text search into query string while preserving structured filters
  useEffect(() => {
    const trimmed = searchText.trim();
    if (trimmed === parsedFilters.text.trim()) return;
    const timer = setTimeout(() => {
      if (
        /(?:^|\s)(?:is|state|draft|label|repo|author|assignee|review-requested|reviewed-by|mentions):/i.test(
          trimmed,
        )
      ) {
        const reparsed = parseQuery(trimmed, activeKind);
        const merged: Filters = {
          ...parsedFilters,
          ...reparsed,
          state: reparsed.state !== "all" ? reparsed.state : parsedFilters.state,
          labels: reparsed.labels.length > 0 ? reparsed.labels : parsedFilters.labels,
        };
        setQueryString(formatQuery(merged));
      } else {
        setQueryString(formatQuery({ ...parsedFilters, text: trimmed }));
      }
    }, 280);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText]);

  const listScope = useActionScope("gitea-list", {
    active: (isSplit || !selectedTask) && pageKind !== "projects",
  });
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
      setDetailExpanded(false);
      await queryClient.invalidateQueries({ queryKey: ["gitea", host.id] });
      toast.show("已切换 Gitea 登录", { variant: "success" });
    } else {
      toast.error(hostSettings.saveError ?? "切换失败");
    }
  };

  const refreshAll = async () => {
    const refreshBranchPull =
      workspaceCwd && lookupBranch
        ? fetchPullByBranch({ cwd: workspaceCwd, branch: lookupBranch, fresh: true })
            .then((res) => {
              if (res.ok) {
                queryClient.setQueryData(
                  giteaKeys.pullByBranch(host.id, workspaceCwd, lookupBranch),
                  res.value,
                );
              }
            })
            .catch(() => {})
        : queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "pullByBranch"] });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "pullFacts"] }),
      queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "repoFacts"] }),
      queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "tasks"] }),
      queryClient.invalidateQueries({ queryKey: ["gitea-paseo-ws", host.id] }),
      refreshBranchPull,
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

  // Non-split drill-down detail view
  if (!isSplit && selectedTask) {
    return (
      <View
        style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width;
          if (Math.abs(w - containerWidth) > 2) setContainerWidth(w);
        }}
      >
        <DetailView
          key={keyOf(selectedTask.task)}
          theme={theme}
          host={host}
          layout={layout}
          navigation={navigation}
          initialTask={selectedTask.task}
          initialTab={selectedTask.tab}
          embedded={false}
          expanded={detailExpanded}
          onToggleExpand={containerWidth >= 960 ? () => setDetailExpanded(false) : undefined}
          linkedWorkspaceId={findLinkedWorkspace(selectedTask.task)}
          findLinkedWorkspace={findLinkedWorkspace}
          currentWorkspaceId={workspaceId ?? null}
          onBack={() => {
            setSelectedTask(null);
            setDetailExpanded(false);
          }}
          onChanged={() => {
            void queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "pullFacts"] });
            void queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "pullByBranch"] });
            void queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "tasks"] });
            void queryClient.invalidateQueries({ queryKey: ["gitea-paseo-ws", host.id] });
          }}
        />
      </View>
    );
  }

  const repos = reposQuery.data ?? [];
  const presets = activeKind === "issues" ? ISSUE_PRESETS : PR_PRESETS;
  const extraBadges = pageKind === "projects" ? [] : extraFiltersOf(parsedFilters);
  const totalPages = taskPage ? Math.max(1, Math.ceil(taskPage.total / taskPage.pageSize)) : 1;
  const repoLabel = effectiveRepo ? shortRepoName(effectiveRepo) : "全部仓库";
  const accentColors = softToneColors(theme, "accent");

  const paneHeaderNode = (
    <View
      style={{
        paddingHorizontal: 12,
        paddingTop: 10,
        paddingBottom: 8,
        gap: 8,
        borderBottomWidth: 1,
        borderBottomColor: hairline(theme),
        backgroundColor: theme.colors.surface0,
      }}
    >
      {/* Row 1: borderless inline tabs + quiet action icons + circular account avatar */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
        {(
          [
            ["pulls", "PR"],
            ["issues", "Issue"],
            ["projects", "看板"],
          ] as const
        ).map(([id, label]) => {
          const active = pageKind === id;
          return (
            <Pressable
              key={id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                persistView({ page: id });
                setPageNum(1);
                setSelectedTask(null);
                setDetailExpanded(false);
                if (id === "issues") setSearchText(parseQuery(issueQuery, "issues").text);
                else if (id === "pulls") setSearchText(parseQuery(pullQuery, "pulls").text);
              }}
              style={(state) => ({
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: RADIUS.pill,
                backgroundColor: active
                  ? theme.colors.surface2
                  : state.pressed
                    ? pressedFill(theme)
                    : isHovered(state)
                      ? hoverFill(theme)
                      : "transparent",
              })}
            >
              <Text
                style={{
                  color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                  fontSize: fs.sm,
                  fontWeight: active ? "500" : "400",
                }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}

        <View style={{ flex: 1 }} />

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
          variant="ghost"
          size="sm"
          accessibilityLabel="新建 Issue"
          onPress={() => setNewIssueOpen(true)}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`账号：${account.login}`}
          onPress={() => setAccountMenuOpen(true)}
          style={(state) => ({
            width: 24,
            height: 24,
            borderRadius: 12,
            marginLeft: 2,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.colors.surface2,
            borderWidth: 1,
            borderColor: hairline(theme),
            opacity: state.pressed ? 0.72 : isHovered(state) ? 0.88 : 1,
          })}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: 10, fontWeight: "500" }}>
            {(account.login || "?").slice(0, 1).toUpperCase()}
          </Text>
        </Pressable>
      </View>

      {/* Row 2: Integrated search field (hidden on Kanban tab) */}
      {pageKind !== "projects" ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            backgroundColor: theme.colors.surface1,
            borderWidth: 1,
            borderColor: hairline(theme),
            borderRadius: RADIUS.sm,
            paddingHorizontal: 9,
            minHeight: 32,
          }}
        >
          <Icon name="Search" size={13} color={theme.colors.foregroundMuted} />
          <TextInput
            ref={searchRef}
            value={searchText}
            onChangeText={setSearchText}
            placeholder="搜索标题、编号或关键词…"
            placeholderTextColor={theme.colors.foregroundMuted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() =>
              setQueryString(formatQuery({ ...parsedFilters, text: searchText.trim() }))
            }
            style={{
              flex: 1,
              color: theme.colors.foreground,
              fontSize: fs.sm,
              paddingVertical: 4,
              minWidth: 0,
            }}
          />
          {searchText ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清除搜索"
              onPress={() => {
                setSearchText("");
                setQueryString(formatQuery({ ...parsedFilters, text: "" }));
              }}
              hitSlop={4}
            >
              <Icon name="X" size={13} color={theme.colors.foregroundMuted} />
            </Pressable>
          ) : !isNarrow && typeof Shortcut === "function" ? (
            <Shortcut action="search.focus" />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="筛选条件"
            onPress={() => setFilterOpen(true)}
            hitSlop={4}
            style={(state) => ({
              width: 24,
              height: 24,
              borderRadius: 6,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: state.pressed
                ? pressedFill(theme)
                : isHovered(state)
                  ? hoverFill(theme)
                  : "transparent",
            })}
          >
            <Icon
              name="ListFilter"
              size={13}
              color={
                extraBadges.length > 0 ? theme.colors.foreground : theme.colors.foregroundMuted
              }
            />
            {extraBadges.length > 0 ? (
              <View
                style={{
                  position: "absolute",
                  top: 3,
                  right: 3,
                  width: 6,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: theme.colors.accent,
                }}
              />
            ) : null}
          </Pressable>
        </View>
      ) : null}

      {/* Row 3: Borderless scope & quick-filter strip */}
      <ScrollView
        horizontal
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ gap: 4, alignItems: "center" }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`选择仓库，当前：${repoLabel}`}
          onPress={() => setRepoPickerOpen(true)}
          style={(state) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            paddingHorizontal: 7,
            paddingVertical: 4,
            borderRadius: 6,
            backgroundColor: state.pressed
              ? pressedFill(theme)
              : isHovered(state)
                ? hoverFill(theme)
                : "transparent",
            maxWidth: 180,
          })}
        >
          <Icon name="FolderGit2" size={13} color={theme.colors.foregroundMuted} />
          {isUsingAutoRepo ? (
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: theme.colors.statusSuccess,
              }}
            />
          ) : null}
          <Text
            numberOfLines={1}
            ellipsizeMode="middle"
            style={{
              color: theme.colors.foreground,
              fontSize: fs.sm - 1,
              fontWeight: "500",
              flexShrink: 1,
            }}
          >
            {repoLabel}
          </Text>
          <Icon name="ChevronDown" size={11} color={theme.colors.foregroundMuted} />
        </Pressable>

        {pageKind === "projects" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="在浏览器中打开仓库"
            onPress={() =>
              void openExternalUrl(
                effectiveRepo ? `${account.url}/${effectiveRepo}` : account.url,
              )
            }
            style={(state) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              paddingHorizontal: 7,
              paddingVertical: 4,
              borderRadius: 6,
              backgroundColor: state.pressed
                ? pressedFill(theme)
                : isHovered(state)
                  ? hoverFill(theme)
                  : "transparent",
            })}
          >
            <Icon name="ExternalLink" size={12} color={theme.colors.foregroundMuted} />
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm - 1 }}>
              在浏览器打开
            </Text>
          </Pressable>
        ) : (
          <>
            <View
              style={{
                width: 1,
                height: 12,
                backgroundColor: hairline(theme),
                marginHorizontal: 2,
              }}
            />
            {presets.map((preset) => {
              const active = isPresetActive(parsedFilters, preset);
              return (
                <Pressable
                  key={preset.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => applyFilterPatch(preset.patch)}
                  style={(state) => ({
                    paddingHorizontal: 9,
                    paddingVertical: 3.5,
                    borderRadius: RADIUS.pill,
                    backgroundColor: active
                      ? theme.colors.surface2
                      : state.pressed
                        ? pressedFill(theme)
                        : isHovered(state)
                          ? hoverFill(theme)
                          : "transparent",
                  })}
                >
                  <Text
                    style={{
                      color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                      fontSize: fs.sm - 1,
                      fontWeight: active ? "500" : "400",
                    }}
                  >
                    {preset.label}
                  </Text>
                </Pressable>
              );
            })}

            {extraBadges.map((badge) => (
              <Pressable
                key={badge.label}
                accessibilityRole="button"
                accessibilityLabel={`移除 ${badge.label}`}
                onPress={() => applyFilterPatch(badge.drop)}
                style={(state) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 3,
                  paddingHorizontal: 7,
                  paddingVertical: 3,
                  borderRadius: 6,
                  backgroundColor: theme.colors.surface2,
                  opacity: state.pressed ? 0.72 : isHovered(state) ? 0.88 : 1,
                })}
              >
                <Text style={{ color: theme.colors.foreground, fontSize: fs.sm - 1 }}>
                  {badge.label}
                </Text>
                <Icon name="X" size={10} color={theme.colors.foregroundMuted} />
              </Pressable>
            ))}

            {extraBadges.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setSearchText("");
                  setQueryString(formatQuery({ ...blank(activeKind), state: "open" }));
                }}
                style={(state) => ({
                  paddingHorizontal: 6,
                  paddingVertical: 3,
                  borderRadius: 6,
                  backgroundColor: isHovered(state) ? hoverFill(theme) : "transparent",
                })}
              >
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm - 1 }}>
                  重置
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );

  const listItemsNode = (
    <>
      {taskPage?.partial ? (
        <WarningBanner
          theme={theme}
          message="Gitea 不支持这个筛选组合，只检查了前 500 项。请选择具体仓库缩小范围。"
        />
      ) : null}

      {tasksQuery.isLoading ? (
        <SkeletonList theme={theme} rows={isSplit ? 7 : 8} />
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
          description="试试切换筛选条件或调整搜索关键词。"
        />
      ) : (
        <View style={{ gap: 2 }}>
          {taskPage.items.map((task) => {
            const k = keyOf(task);
            const isSelected = Boolean(selectedTask && keyOf(selectedTask.task) === k);
            return (
              <TaskFeedItem
                key={k}
                theme={theme}
                host={host}
                navigation={navigation}
                task={task}
                showRepo={!effectiveRepo}
                isSplit={isSplit}
                isNarrow={isNarrow}
                selected={isSelected}
                linkedWorkspaceId={findLinkedWorkspace(task)}
                findLinkedWorkspace={findLinkedWorkspace}
                onOpen={(tab = "talk") => setSelectedTask({ task, tab })}
                onStart={(facts) => setStartTarget({ task, facts })}
              />
            );
          })}
        </View>
      )}
    </>
  );

  const paginationNode =
    taskPage && taskPage.items.length > 0 ? (
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingVertical: 8,
          paddingHorizontal: isSplit ? 12 : 4,
          borderTopWidth: isSplit ? 1 : 0,
          borderTopColor: isSplit ? hairline(theme) : "transparent",
        }}
      >
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm - 1 }}>
          共 {taskPage.total} 项
          {totalPages > 1 ? ` · ${pageNum}/${totalPages}` : ""}
        </Text>
        {totalPages > 1 ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
            <ActionButton
              theme={theme}
              icon="ChevronLeft"
              variant="ghost"
              size="sm"
              accessibilityLabel="上一页"
              disabled={pageNum <= 1}
              onPress={() => setPageNum((p) => Math.max(1, p - 1))}
            />
            {isSplit
              ? null
              : pageNumbers(pageNum, totalPages).map((entry, idx) =>
                  entry === null ? (
                    <Text
                      key={`gap-${idx}`}
                      style={{
                        color: theme.colors.foregroundMuted,
                        fontSize: fs.sm - 1,
                        paddingHorizontal: 3,
                      }}
                    >
                      …
                    </Text>
                  ) : (
                    <ActionButton
                      key={entry}
                      theme={theme}
                      label={String(entry)}
                      variant={entry === pageNum ? "outline" : "ghost"}
                      size="sm"
                      onPress={() => setPageNum(entry)}
                    />
                  ),
                )}
            <ActionButton
              theme={theme}
              icon="ChevronRight"
              variant="ghost"
              size="sm"
              accessibilityLabel="下一页"
              disabled={pageNum >= totalPages}
              onPress={() => setPageNum((p) => Math.min(totalPages, p + 1))}
            />
          </View>
        ) : null}
      </View>
    ) : null;

  return (
    <View
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (Math.abs(w - containerWidth) > 2) setContainerWidth(w);
      }}
    >
      {isSplit ? (
        <View style={{ flex: 1, flexDirection: "row", minHeight: 0 }}>
          {/* Left Pane: fixed 360px per Paseo docs/design.md */}
          <View
            style={{
              width: 360,
              borderRightWidth: 1,
              borderRightColor: hairline(theme),
              backgroundColor: theme.colors.surface0,
              minHeight: 0,
            }}
          >
            {paneHeaderNode}
            {workspaceId ? (
              <CurrentWorkspaceLinkBanner
                theme={theme}
                workspaceId={workspaceId}
                branchPull={branchPull}
                effectiveRepo={effectiveRepo}
                onOpenLink={(link) => {
                  void fetchTaskDetail({
                    kind: link.kind,
                    repo: link.repo,
                    number: link.number,
                  })
                    .then(unwrapResult)
                    .then((detail) => setSelectedTask({ task: detail.task, tab: "talk" }))
                    .catch((err) => toast.error(errorText(err)));
                }}
                onOpenTask={(task) => setSelectedTask({ task, tab: "talk" })}
              />
            ) : null}
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 6 }}>
              {listItemsNode}
            </ScrollView>
            {paginationNode}
          </View>

          {/* Right Pane: starts cleanly from y=0 */}
          <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            {selectedTask ? (
              <DetailView
                key={keyOf(selectedTask.task)}
                theme={theme}
                host={host}
                layout={layout}
                navigation={navigation}
                initialTask={selectedTask.task}
                initialTab={selectedTask.tab}
                embedded
                expanded={false}
                onToggleExpand={() => setDetailExpanded(true)}
                linkedWorkspaceId={findLinkedWorkspace(selectedTask.task)}
                findLinkedWorkspace={findLinkedWorkspace}
                currentWorkspaceId={workspaceId ?? null}
                onBack={() => setSelectedTask(null)}
                onChanged={() => {
                  void queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "pullFacts"] });
                  void queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "pullByBranch"] });
                  void queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "tasks"] });
                  void queryClient.invalidateQueries({ queryKey: ["gitea-paseo-ws", host.id] });
                }}
              />
            ) : (
              <EmptyState
                theme={theme}
                icon={pageKind === "pulls" ? "GitPullRequest" : "CircleDot"}
                title={pageKind === "pulls" ? "选择一条 PR 查看详情" : "选择一条 Issue 查看详情"}
                description="点击左侧列表预览对话、Checks 与评审状态，或直接交给 Agent 处理。"
              />
            )}
          </View>
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          {paneHeaderNode}
          {pageKind === "projects" ? (
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{
                padding: isNarrow ? 12 : 18,
                gap: 12,
                flexGrow: 1,
              }}
            >
              <BoardsView
                theme={theme}
                host={host}
                repo={effectiveRepo}
                selectedBoardId={boardId}
                onSelectBoard={(id) => persistView({ boardId: id })}
                onOpenTask={(task) => setSelectedTask({ task, tab: "talk" })}
                onStartTask={(task) => setStartTarget({ task, facts: null })}
              />
            </ScrollView>
          ) : (
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{
                paddingHorizontal: isNarrow ? 6 : 16,
                paddingVertical: 10,
                alignItems: "center",
              }}
            >
              <View style={{ width: "100%", maxWidth: 820, gap: 6 }}>
                {workspaceId ? (
                  <View style={{ marginHorizontal: -8, marginTop: -8, marginBottom: 4 }}>
                    <CurrentWorkspaceLinkBanner
                      theme={theme}
                      workspaceId={workspaceId}
                      branchPull={branchPull}
                      effectiveRepo={effectiveRepo}
                      onOpenLink={(link) => {
                        void fetchTaskDetail({
                          kind: link.kind,
                          repo: link.repo,
                          number: link.number,
                        })
                          .then(unwrapResult)
                          .then((detail) => setSelectedTask({ task: detail.task, tab: "talk" }))
                          .catch((err) => toast.error(errorText(err)));
                      }}
                      onOpenTask={(task) => setSelectedTask({ task, tab: "talk" })}
                    />
                  </View>
                ) : null}
                {workspaceBranch && !effectiveRepo ? (
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: fs.sm - 1,
                      paddingHorizontal: 10,
                    }}
                  >
                    当前分支：{workspaceBranch}
                  </Text>
                ) : null}
                {listItemsNode}
                {paginationNode}
              </View>
            </ScrollView>
          )}
        </View>
      )}

      {/* Modals */}
      <SearchablePickerModal
        theme={theme}
        title="选择仓库"
        modalIcon="FolderGit2"
        itemIcon="FolderGit2"
        open={repoPickerOpen}
        onOpenChange={setRepoPickerOpen}
        options={[
          { value: "", label: "全部仓库", hint: "跨全部有权限的仓库浏览" },
          ...repos.map((name) => ({
            value: name,
            label: shortRepoName(name),
            hint: name,
            badge: autoDetectedRepo === name ? "当前工作区" : undefined,
            badgeTone: autoDetectedRepo === name ? ("good" as const) : undefined,
          })),
        ]}
        selected={[effectiveRepo ?? ""]}
        placeholder="搜索仓库名"
        onConfirm={([picked]) => {
          const next = picked || null;
          setSelectedTask(null);
          setDetailExpanded(false);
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
        onApply={(nextQuery) => {
          setQueryString(nextQuery);
          setSearchText(parseQuery(nextQuery, activeKind).text);
        }}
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
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              padding: 12,
              borderRadius: RADIUS.md,
              backgroundColor: theme.colors.surface2,
              borderWidth: 1,
              borderColor: hairline(theme),
            }}
          >
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: accentColors.bg,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: accentColors.fg, fontSize: fs.base, fontWeight: "500" }}>
                {(account.login || "?").slice(0, 1).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={{ color: theme.colors.foreground, fontSize: fs.base, fontWeight: "500" }}>
                  {account.login}
                </Text>
                <StatusPill
                  theme={theme}
                  tone="good"
                  label={account.source === "tea" ? "tea CLI" : "环境变量"}
                />
              </View>
              <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                {account.url}
              </Text>
            </View>
          </View>

          {logins.length > 1 ? (
            <View style={{ gap: 6 }}>
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "500" }}>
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
                    variant={active ? "tinted" : "outline"}
                    onPress={() => {
                      setAccountMenuOpen(false);
                      void handleSelectLogin(entry.name);
                    }}
                    style={{ justifyContent: "flex-start" }}
                  />
                );
              })}
            </View>
          ) : null}

          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, lineHeight: fs.sm * 1.5 }}>
            外观主题可在 Paseo 的 Settings → Appearance 中切换 “Gitea Light” 或 “Gitea Dark”。
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <ActionButton
              theme={theme}
              icon="ExternalLink"
              label="打开 Gitea"
              onPress={() => {
                setAccountMenuOpen(false);
                void openExternalUrl(account.url);
              }}
              style={{ flex: 1 }}
            />
            <ActionButton
              theme={theme}
              icon="RefreshCw"
              label="重新检测"
              onPress={() => {
                setAccountMenuOpen(false);
                void queryClient.invalidateQueries({ queryKey: ["gitea", host.id] });
              }}
              style={{ flex: 1 }}
            />
          </View>
        </Modal.Content>
      </Modal>

      {startTarget ? (
        <StartAgentModal
          theme={theme}
          host={host}
          navigation={navigation}
          open={true}
          onOpenChange={(next) => !next && setStartTarget(null)}
          task={startTarget.task}
          facts={startTarget.facts}
          currentWorkspaceId={workspaceId ?? null}
          linkedWorkspaceId={findLinkedWorkspace(startTarget.task, startTarget.facts?.head)}
          onLaunched={() => {
            void queryClient.invalidateQueries({ queryKey: ["gitea-paseo-ws", host.id] });
          }}
        />
      ) : null}
    </View>
  );
}
