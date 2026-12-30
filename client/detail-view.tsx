import {
  openExternalUrl,
  useActionHandler,
  useActionScope,
  useRpc,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import {
  copyText,
  Icon,
  Markdown,
  Modal,
  ScrollView,
  Shortcut,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  Pressable,
  Text,
  View,
  type NativeSyntheticEvent,
  type TextInput as NativeTextInput,
  type TextInputKeyPressEventData,
} from "react-native";
import { isPull, keyOf, toneOf } from "../shared/helpers";
import {
  commentRpc,
  repoFactsRpc,
  setAssigneesRpc,
  setLabelsRpc,
  setReviewersRpc,
  taskRpc,
  updateTaskRpc,
  type Check,
  type CheckState,
  type PullFacts,
  type Remark,
  type Task,
  type TaskDetail,
} from "../shared/protocol";
import { ConfirmStateModal, MergeModal, ReviewModal, StartAgentModal } from "./action-modals";
import { errorText, giteaKeys, unwrapResult } from "./api";
import { borderAccent, hairline, hoverFill, isHovered, pressedFill, RADIUS } from "./design";
import {
  ActionButton,
  CHECK,
  EmptyState,
  ErrorBanner,
  fontSizes,
  LabelChip,
  LiveWorkspacePill,
  mergeSummary,
  relativeTime,
  SearchablePickerModal,
  SegmentedControl,
  SkeletonList,
  stateIconName,
  stateToneColor,
  toneColor,
  UserAvatar,
  VERDICT,
  WarningBanner,
} from "./ui-parts";

export type DetailTab = "talk" | "checks";
const drafts = new Map<string, string>();

const CHECK_GROUP_ORDER: CheckState[] = ["failure", "pending", "success", "skipped"];
const CHECK_GROUP_LABELS: Record<CheckState, string> = {
  failure: "失败",
  pending: "运行中",
  success: "通过",
  skipped: "已跳过",
};

function originOf(url: string): string {
  const match = /^(https?:\/\/[^/]+)/i.exec(url);
  return match ? match[1] : "";
}

function shortRepoName(repo: string): string {
  return repo.includes("/") ? repo.split("/")[1] : repo;
}

function summarizeCheckHeadline(checks: Check[]): {
  headline: string;
  detail: string;
  icon: string;
  tone: "good" | "bad" | "warn" | "muted";
} {
  if (checks.length === 0) {
    return { headline: "暂无 Checks", detail: "", icon: "CircleMinus", tone: "muted" };
  }
  const counts: Record<CheckState, number> = {
    failure: 0,
    pending: 0,
    success: 0,
    skipped: 0,
  };
  for (const check of checks) counts[check.state] += 1;

  const parts: string[] = [];
  if (counts.failure > 0) parts.push(`${counts.failure} 失败`);
  if (counts.pending > 0) parts.push(`${counts.pending} 运行中`);
  if (counts.success > 0) parts.push(`${counts.success} 通过`);
  if (counts.skipped > 0) parts.push(`${counts.skipped} 跳过`);

  if (counts.failure > 0) {
    return {
      headline: `${counts.failure} 项 Checks 失败`,
      detail: parts.join(" · "),
      icon: "CircleX",
      tone: "bad",
    };
  }
  if (counts.pending > 0) {
    return {
      headline: `${counts.pending} 项 Checks 运行中`,
      detail: parts.join(" · "),
      icon: "Clock",
      tone: "warn",
    };
  }
  if (counts.success > 0) {
    return {
      headline: `${counts.success} 项 Checks 全部通过`,
      detail: counts.skipped > 0 ? parts.join(" · ") : "",
      icon: "CircleCheck",
      tone: "good",
    };
  }
  return {
    headline: `${counts.skipped} 项 Checks 已跳过`,
    detail: "",
    icon: "CircleMinus",
    tone: "muted",
  };
}

export function DetailView({
  theme,
  host,
  layout,
  navigation,
  initialTask,
  initialTab = "talk",
  embedded = false,
  expanded = false,
  onToggleExpand,
  linkedWorkspaceId = null,
  findLinkedWorkspace,
  currentWorkspaceId = null,
  onBack,
  onChanged,
}: PluginSurfaceProps & {
  initialTask: Task;
  initialTab?: DetailTab;
  embedded?: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
  linkedWorkspaceId?: string | null;
  findLinkedWorkspace?: (task: Task, headBranch?: string) => string | null;
  currentWorkspaceId?: string | null;
  onBack: () => void;
  onChanged: () => void;
}) {
  const fs = fontSizes(theme);
  const toast = useToast();
  const queryClient = useQueryClient();

  const fetchTask = useRpc(taskRpc);
  const fetchRepoFacts = useRpc(repoFactsRpc);
  const submitComment = useRpc(commentRpc);
  const saveTask = useRpc(updateTaskRpc);
  const saveLabels = useRpc(setLabelsRpc);
  const saveAssignees = useRpc(setAssigneesRpc);
  const saveReviewers = useRpc(setReviewersRpc);

  const [checksToggled, setChecksToggled] = useState<boolean | null>(
    initialTab === "checks" ? true : null,
  );
  const [activityOpen, setActivityOpen] = useState(true);
  const [collapsedCards, setCollapsedCards] = useState<Set<string>>(() => new Set());
  const [commentText, setCommentText] = useState(() => drafts.get(keyOf(initialTask)) ?? "");
  const [editing, setEditing] = useState(false);
  const [editTab, setEditTab] = useState<"write" | "preview">("write");
  const [titleDraft, setTitleDraft] = useState("");
  const [bodyDraft, setBodyDraft] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const bodyInputRef = useRef<NativeTextInput>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [stateTarget, setStateTarget] = useState<"open" | "closed" | null>(null);
  const [editKind, setEditKind] = useState<"reviewers" | "assignees" | "labels" | null>(null);

  const pull = isPull(initialTask);
  const kind = pull ? "pulls" : "issues";
  const itemKey = keyOf(initialTask);

  const detailQuery = useQuery({
    queryKey: giteaKeys.task(host.id, kind, initialTask.repo, initialTask.number),
    queryFn: async () =>
      unwrapResult(await fetchTask({ kind, repo: initialTask.repo, number: initialTask.number })),
  });

  const repoFactsQuery = useQuery({
    queryKey: giteaKeys.repoFacts(host.id, initialTask.repo),
    queryFn: async () => unwrapResult(await fetchRepoFacts({ repo: initialTask.repo })),
    enabled: editKind !== null,
    staleTime: 5 * 60 * 1000,
  });

  const detail: TaskDetail | undefined = detailQuery.data;
  const task: Task = detail?.task ?? initialTask;
  const facts: PullFacts | null = detail?.pull ?? null;
  const mergeState = facts && task.state === "open" ? mergeSummary(task, facts) : null;
  const resolvedLinkedWsId =
    linkedWorkspaceId ??
    (facts && findLinkedWorkspace ? findLinkedWorkspace(task, facts.head) : null);

  const refreshAll = async () => {
    onChanged();
    await Promise.all([
      detailQuery.refetch(),
      queryClient.invalidateQueries({ queryKey: ["gitea", host.id, "tasks"] }),
    ]);
  };

  const commentMutation = useMutation({
    mutationFn: async () =>
      unwrapResult(
        await submitComment({
          repo: task.repo,
          number: task.number,
          body: commentText,
        }),
      ),
    onSuccess: async () => {
      drafts.delete(itemKey);
      setCommentText("");
      toast.show("已发表评论", { variant: "success" });
      await refreshAll();
    },
    onError: (err) => toast.error(errorText(err)),
  });

  const bodyTruncated = Boolean(detail?.bodyTruncated);
  const trimmedTitle = titleDraft.trim();
  const titleChanged = trimmedTitle !== task.title.trim();
  const bodyChanged = !bodyTruncated && detail !== undefined && bodyDraft !== detail.body;
  const canSave = Boolean(trimmedTitle) && (titleChanged || bodyChanged);

  const startEditing = (focusBody = false) => {
    if (!detail) return;
    setTitleDraft(task.title);
    setBodyDraft(detail.bodyTruncated ? "" : detail.body);
    setEditTab("write");
    setEditError(null);
    setEditing(true);
    if (focusBody && !detail.bodyTruncated) {
      setTimeout(() => bodyInputRef.current?.focus(), 0);
    }
  };

  const cancelEditing = () => {
    setEditing(false);
    setEditError(null);
    setEditTab("write");
  };

  const updateMutation = useMutation({
    mutationFn: async () =>
      unwrapResult(
        await saveTask({
          kind,
          repo: task.repo,
          number: task.number,
          title: titleChanged ? trimmedTitle : undefined,
          body: bodyChanged ? bodyDraft : undefined,
        }),
      ),
    onSuccess: async () => {
      setEditing(false);
      setEditError(null);
      setEditTab("write");
      toast.show("已保存修改", { variant: "success" });
      await refreshAll();
    },
    onError: (err) => setEditError(errorText(err)),
  });

  const submitEdit = () => {
    if (updateMutation.isPending) return;
    if (!trimmedTitle) {
      setEditError("标题不能为空。");
      return;
    }
    if (!titleChanged && !bodyChanged) return;
    setEditError(null);
    updateMutation.mutate();
  };

  const editScope = useActionScope("gitea-detail-edit", { active: editing });
  useActionHandler(
    "edit.save",
    () => {
      submitEdit();
    },
    { scope: editScope },
  );
  useActionHandler(
    "edit.cancel",
    () => {
      cancelEditing();
    },
    { scope: editScope },
  );

  const handleEditorKeyPress = (event: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
    const native = event.nativeEvent as TextInputKeyPressEventData & {
      metaKey?: boolean;
      ctrlKey?: boolean;
    };
    if (native.key === "Escape") {
      event.preventDefault?.();
      event.stopPropagation?.();
      cancelEditing();
      return;
    }
    if (native.key === "Enter" && (native.metaKey || native.ctrlKey)) {
      event.preventDefault?.();
      event.stopPropagation?.();
      submitEdit();
    }
  };

  const updateLabels = useMutation({
    mutationFn: async (names: string[]) => {
      const rf = repoFactsQuery.data;
      if (!rf) throw new Error("仓库信息尚未加载完成。");
      if (!rf.canWrite) throw new Error("账号没有写入权限。");
      const known = [
        ...rf.labels,
        ...task.labels.filter((l) => !rf.labels.some((other) => other.name === l.name)),
      ];
      const ids = known.filter((l) => names.includes(l.name)).map((l) => l.id);
      return unwrapResult(await saveLabels({ repo: task.repo, number: task.number, labels: ids }));
    },
    onSuccess: async () => {
      toast.show("已更新 Labels", { variant: "success" });
      await refreshAll();
    },
    onError: (err) => toast.error(errorText(err)),
  });

  const updateAssignees = useMutation({
    mutationFn: async (assignees: string[]) => {
      const rf = repoFactsQuery.data;
      if (!rf?.canWrite) throw new Error("账号没有写入权限。");
      return unwrapResult(
        await saveAssignees({ repo: task.repo, number: task.number, assignees }),
      );
    },
    onSuccess: async () => {
      toast.show("已更新 Assignees", { variant: "success" });
      await refreshAll();
    },
    onError: (err) => toast.error(errorText(err)),
  });

  const updateReviewers = useMutation({
    mutationFn: async (next: string[]) => {
      const rf = repoFactsQuery.data;
      if (!rf?.canWrite) throw new Error("账号没有写入权限。");
      const waiting = (facts?.reviewers ?? [])
        .filter((entry) => entry.verdict === "waiting" && !entry.team)
        .map((entry) => entry.user.login);
      const add = next.filter((login) => !waiting.includes(login));
      const remove = waiting.filter((login) => !next.includes(login));
      return unwrapResult(
        await saveReviewers({ repo: task.repo, number: task.number, add, remove }),
      );
    },
    onSuccess: async () => {
      toast.show("已更新 Reviewers", { variant: "success" });
      await refreshAll();
    },
    onError: (err) => toast.error(errorText(err)),
  });

  const toggleCard = (key: string) => {
    setCollapsedCards((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const renderActivityCard = (
    remark: Pick<Remark, "key" | "author" | "at" | "body" | "verdict" | "place">,
  ) => {
    const verdict = remark.verdict ? VERDICT[remark.verdict] : null;
    const hasBody = Boolean(remark.body && remark.body.trim());
    const collapsed = hasBody && collapsedCards.has(remark.key);

    return (
      <View
        key={remark.key}
        style={{
          borderRadius: RADIUS.lg,
          borderWidth: 1,
          borderColor: hairline(theme),
          backgroundColor: theme.colors.surface1,
          overflow: "hidden",
        }}
      >
        {remark.place ? (
          <View
            style={{
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderBottomWidth: 1,
              borderBottomColor: hairline(theme),
              backgroundColor: theme.colors.surface0,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: fs.code - 1,
                fontFamily: "monospace",
              }}
            >
              {remark.place}
            </Text>
          </View>
        ) : null}

        <Pressable
          disabled={!hasBody}
          accessibilityRole={hasBody ? "button" : "text"}
          onPress={() => toggleCard(remark.key)}
          style={(state) => ({
            minHeight: 36,
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 7,
            paddingHorizontal: 12,
            paddingVertical: 7,
            backgroundColor: hasBody
              ? state.pressed
                ? pressedFill(theme)
                : isHovered(state)
                  ? hoverFill(theme)
                  : "transparent"
              : "transparent",
          })}
        >
          <UserAvatar theme={theme} hostId={host.id} user={remark.author} size={20} />
          <Text
            numberOfLines={1}
            style={{ color: theme.colors.foreground, fontSize: fs.sm, fontWeight: "400" }}
          >
            {remark.author.login}
          </Text>
          {verdict ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Icon name={verdict.icon} size={12} color={toneColor(theme, verdict.tone)} />
              <Text
                style={{
                  color: toneColor(theme, verdict.tone),
                  fontSize: fs.sm - 0.5,
                  fontWeight: "400",
                }}
              >
                {verdict.text}
              </Text>
            </View>
          ) : null}
          <View style={{ flex: 1 }} />
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm - 0.5 }}>
            {relativeTime(remark.at)}
          </Text>
          {collapsed ? (
            <Icon name="ChevronRight" size={13} color={theme.colors.foregroundMuted} />
          ) : null}
        </Pressable>

        {hasBody && !collapsed ? (
          <View style={{ paddingHorizontal: 14, paddingTop: 2, paddingBottom: 12 }}>
            <Markdown>{remark.body}</Markdown>
          </View>
        ) : null}
      </View>
    );
  };

  const renderProperty = (
    title: string,
    hasValue: boolean,
    content: React.ReactNode,
    onPress?: () => void,
  ) => {
    const inner = (
      <>
        <Text
          style={{
            color: theme.colors.foregroundMuted,
            fontSize: fs.sm - 0.5,
            fontWeight: "400",
          }}
        >
          {title}
        </Text>
        {hasValue ? (
          content
        ) : (
          <Text
            style={{
              color: theme.colors.foregroundMuted,
              fontSize: fs.sm - 0.5,
              fontWeight: "400",
              opacity: 0.7,
            }}
          >
            添加
          </Text>
        )}
      </>
    );
    if (onPress) {
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title}
          onPress={onPress}
          style={(state) => ({
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 6,
            paddingVertical: 3,
            borderRadius: 6,
            backgroundColor: state.pressed
              ? pressedFill(theme)
              : isHovered(state)
                ? hoverFill(theme)
                : "transparent",
          })}
        >
          {inner}
        </Pressable>
      );
    }
    return (
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 6,
          paddingVertical: 3,
        }}
      >
        {inner}
      </View>
    );
  };

  const propertiesStrip = detail ? (
    <View
      style={{
        borderTopWidth: 1,
        borderBottomWidth: 1,
        borderColor: hairline(theme),
        paddingVertical: 8,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: 14,
        rowGap: 6,
      }}
    >
      {facts
        ? renderProperty(
            "Reviewers",
            facts.reviewers.length > 0,
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              {facts.reviewers.map((entry) => (
                <View
                  key={`${entry.team ? "t" : "u"}:${entry.user.login}`}
                  style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                >
                  <UserAvatar theme={theme} hostId={host.id} user={entry.user} size={16} />
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.foreground,
                      fontSize: fs.sm - 0.5,
                      fontWeight: "400",
                    }}
                  >
                    {entry.user.login}
                  </Text>
                  <Icon
                    name={VERDICT[entry.verdict].icon}
                    size={11}
                    color={toneColor(theme, VERDICT[entry.verdict].tone)}
                  />
                </View>
              ))}
            </View>,
            () => setEditKind("reviewers"),
          )
        : null}

      {renderProperty(
        "Assignees",
        task.assignees.length > 0,
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          {task.assignees.map((user) => (
            <View key={user.login} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <UserAvatar theme={theme} hostId={host.id} user={user} size={16} />
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.foreground,
                  fontSize: fs.sm - 0.5,
                  fontWeight: "400",
                }}
              >
                {user.login}
              </Text>
            </View>
          ))}
        </View>,
        () => setEditKind("assignees"),
      )}

      {renderProperty(
        "Labels",
        task.labels.length > 0,
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
          {task.labels.map((label) => (
            <LabelChip key={label.name} theme={theme} label={label} />
          ))}
        </View>,
        () => setEditKind("labels"),
      )}

      {detail.milestone
        ? renderProperty(
            "Milestone",
            true,
            <Text
              style={{ color: theme.colors.foreground, fontSize: fs.sm - 0.5, fontWeight: "400" }}
            >
              {detail.milestone}
            </Text>,
          )
        : null}
    </View>
  ) : null;

  const tone = toneOf(task);
  const stateColor = stateToneColor(theme, tone);
  const stateLabel =
    tone === "merged"
      ? "已合并"
      : tone === "closed"
        ? "已关闭"
        : tone === "draft"
          ? "Draft"
          : "Open";

  const hasProblemOrPendingCheck = Boolean(
    facts?.checks.some((c) => c.state === "failure" || c.state === "pending"),
  );
  const checksOpen =
    checksToggled !== null ? checksToggled : initialTab === "checks" || hasProblemOrPendingCheck;

  const checkGroups = facts
    ? CHECK_GROUP_ORDER.map((status) => ({
        status,
        items: facts.checks.filter((c) => c.state === status),
      })).filter((g) => g.items.length > 0)
    : [];

  const approvals = (detail?.thread ?? []).filter((r) => r.verdict === "approved").length;
  const changesRequested = (detail?.thread ?? []).filter((r) => r.verdict === "changes").length;
  const commentCount = (detail?.thread ?? []).filter(
    (r) => !r.verdict || r.verdict === "commented",
  ).length;

  const hasCommentDraft = commentText.trim().length > 0;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      {/* Slim 44px Top Bar */}
      <View
        style={{
          height: 44,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: layout.compact ? 10 : 16,
          borderBottomWidth: 1,
          borderBottomColor: hairline(theme),
          backgroundColor: theme.colors.surface0,
        }}
      >
        {!embedded ? (
          <ActionButton
            theme={theme}
            icon="ArrowLeft"
            variant="ghost"
            size="sm"
            accessibilityLabel="返回列表"
            onPress={onBack}
          />
        ) : null}
        {onToggleExpand ? (
          <ActionButton
            theme={theme}
            icon={expanded ? "Minimize2" : "Maximize2"}
            variant="ghost"
            size="sm"
            accessibilityLabel={expanded ? "恢复分栏视图" : "展开详情"}
            onPress={onToggleExpand}
          />
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`复制 ${itemKey}`}
          onPress={async () => {
            try {
              await copyText(itemKey);
              toast.show(`已复制 ${itemKey}`, { variant: "success" });
            } catch {
              toast.error("无法复制");
            }
          }}
          style={(state) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 7,
            paddingVertical: 4,
            borderRadius: RADIUS.pill,
            backgroundColor: state.pressed
              ? pressedFill(theme)
              : isHovered(state)
                ? hoverFill(theme)
                : "transparent",
            flexShrink: 1,
          })}
        >
          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.foregroundMuted,
              fontSize: fs.sm,
              fontFamily: "monospace",
              fontWeight: "400",
            }}
          >
            {shortRepoName(task.repo)} / #{task.number}
          </Text>
        </Pressable>

        <ActionButton
          theme={theme}
          icon="ExternalLink"
          variant="ghost"
          size="sm"
          accessibilityLabel="在浏览器打开"
          onPress={() => void openExternalUrl(task.url)}
        />

        <View style={{ flex: 1, minWidth: 6 }} />

        {resolvedLinkedWsId ? (
          <LiveWorkspacePill
            theme={theme}
            hostId={host.id}
            workspaceId={resolvedLinkedWsId}
            navigation={navigation}
          />
        ) : null}

        {facts && task.state === "open" ? (
          <>
            <ActionButton
              theme={theme}
              icon={layout.compact ? "MessageSquare" : undefined}
              label={layout.compact ? undefined : "Review"}
              variant="outline"
              size="sm"
              accessibilityLabel="提交 Review"
              onPress={() => setReviewOpen(true)}
            />
            {!task.draft ? (
              <ActionButton
                theme={theme}
                icon="GitMerge"
                label={layout.compact ? undefined : "Merge"}
                variant={mergeState?.ready ? "tinted" : "outline"}
                size="sm"
                accessibilityLabel="Merge PR"
                onPress={() => setMergeOpen(true)}
              />
            ) : null}
          </>
        ) : null}

        <ActionButton
          theme={theme}
          icon="Sparkles"
          label={layout.compact ? undefined : "交给 Agent"}
          variant="primary"
          size="sm"
          accessibilityLabel="交给 Agent 处理"
          onPress={() => setStartOpen(true)}
        />

        <ActionButton
          theme={theme}
          icon="Ellipsis"
          variant="ghost"
          size="sm"
          accessibilityLabel="更多操作"
          onPress={() => setMoreOpen(true)}
        />
      </View>

      {/* Centered 720px Paseo Reading Column */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: layout.compact ? 14 : 24,
          paddingVertical: layout.compact ? 16 : 22,
          alignItems: "center",
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ width: "100%", maxWidth: 720, gap: 16 }}>
          {/* Quiet Paseo PullRequestPane Hero */}
          <View style={{ gap: 10 }}>
            {editing ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <TextInput
                  value={titleDraft}
                  onChangeText={(value) => {
                    setTitleDraft(value);
                    if (editError) setEditError(null);
                  }}
                  onKeyPress={handleEditorKeyPress}
                  onSubmitEditing={() => {
                    if (bodyTruncated) submitEdit();
                    else bodyInputRef.current?.focus();
                  }}
                  placeholder="输入标题…"
                  placeholderTextColor={theme.colors.foregroundMuted}
                  maxLength={255}
                  returnKeyType={bodyTruncated ? "done" : "next"}
                  style={{
                    flex: 1,
                    color: theme.colors.foreground,
                    fontSize: fs.lg,
                    fontWeight: "500",
                    backgroundColor: theme.colors.surface1,
                    borderWidth: 1,
                    borderColor: borderAccent(theme),
                    borderRadius: RADIUS.sm,
                    paddingHorizontal: 11,
                    paddingVertical: 8,
                    minWidth: 0,
                  }}
                />
                <Text
                  style={{
                    color: theme.colors.foregroundMuted,
                    fontSize: fs.base,
                    fontWeight: "400",
                  }}
                >
                  #{task.number}
                </Text>
              </View>
            ) : (
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                <Text
                  style={{
                    flex: 1,
                    color: theme.colors.foreground,
                    fontSize: fs.lg + 2,
                    fontWeight: "500",
                    lineHeight: (fs.lg + 2) * 1.38,
                  }}
                >
                  {task.title}{" "}
                  <Text style={{ color: theme.colors.foregroundMuted, fontWeight: "400" }}>
                    #{task.number}
                  </Text>
                </Text>
                {detail ? (
                  <ActionButton
                    theme={theme}
                    icon="Pencil"
                    variant="ghost"
                    size="sm"
                    accessibilityLabel="编辑标题和描述"
                    onPress={() => startEditing(false)}
                  />
                ) : null}
              </View>
            )}

            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Icon name={stateIconName(task)} size={14} color={stateColor} />
                <Text style={{ color: stateColor, fontSize: fs.sm, fontWeight: "400" }}>
                  {stateLabel}
                </Text>
              </View>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <UserAvatar theme={theme} hostId={host.id} user={task.author} size={16} />
                <Text
                  style={{ color: theme.colors.foreground, fontSize: fs.sm, fontWeight: "400" }}
                >
                  {task.author.login}
                </Text>
              </View>

              {facts ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`复制分支名 ${facts.head}`}
                  onPress={async () => {
                    try {
                      await copyText(facts.head);
                      toast.show("已复制分支名", { variant: "success" });
                    } catch {
                      toast.error("无法复制");
                    }
                  }}
                  style={(state) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    paddingHorizontal: 7,
                    paddingVertical: 2,
                    borderRadius: RADIUS.pill,
                    backgroundColor: state.pressed
                      ? pressedFill(theme)
                      : isHovered(state)
                        ? theme.colors.surface2
                        : theme.colors.surface1,
                  })}
                >
                  <Icon name="GitBranch" size={11} color={theme.colors.foregroundMuted} />
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: fs.code - 1,
                      fontFamily: "monospace",
                    }}
                  >
                    {facts.head} → {facts.base}
                  </Text>
                </Pressable>
              ) : null}

              {facts && (facts.additions > 0 || facts.deletions > 0) ? (
                <Text style={{ fontSize: fs.sm, fontFamily: "monospace", fontWeight: "400" }}>
                  <Text style={{ color: theme.colors.statusSuccess }}>+{facts.additions}</Text>
                  <Text style={{ color: theme.colors.foregroundMuted }}> </Text>
                  <Text style={{ color: theme.colors.statusDanger }}>−{facts.deletions}</Text>
                </Text>
              ) : null}

              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                {relativeTime(task.updatedAt)}
              </Text>
            </View>

            {/* Borderless Paseo MergeConflictsNotice style warning */}
            {mergeState && !mergeState.ready && !task.draft ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 }}>
                <Icon name="TriangleAlert" size={14} color={theme.colors.statusWarning} />
                <Text
                  style={{
                    flex: 1,
                    color: theme.colors.statusWarning,
                    fontSize: fs.sm,
                    fontWeight: "400",
                  }}
                >
                  当前暂不可直接合并（可能存在冲突或等待 Checks 完成），仍可点 Merge 开启自动合并
                </Text>
              </View>
            ) : null}
          </View>

          {/* Borderless Key-Value Properties Strip */}
          {propertiesStrip}

          {/* Body Loading / Error */}
          {detailQuery.isLoading && !detail ? (
            <SkeletonList theme={theme} rows={4} />
          ) : detailQuery.isError && !detail ? (
            <ErrorBanner
              theme={theme}
              message={errorText(detailQuery.error)}
              onRetry={() => void detailQuery.refetch()}
            />
          ) : detail ? (
            <View style={{ gap: 16 }}>
              {/* Paseo Collapsible Checks Disclosure Section */}
              {facts ? (() => {
                const summary = summarizeCheckHeadline(facts.checks);
                return (
                  <View
                    style={{
                      borderRadius: RADIUS.lg,
                      borderWidth: 1,
                      borderColor: hairline(theme),
                      backgroundColor: theme.colors.surface1,
                      overflow: "hidden",
                    }}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: checksOpen }}
                      disabled={facts.checks.length === 0}
                      onPress={() => setChecksToggled(!checksOpen)}
                      style={(state) => ({
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                        paddingHorizontal: 14,
                        paddingVertical: 11,
                        backgroundColor:
                          facts.checks.length > 0
                            ? state.pressed
                              ? pressedFill(theme)
                              : isHovered(state)
                                ? hoverFill(theme)
                                : "transparent"
                            : "transparent",
                      })}
                    >
                      <Icon name={summary.icon} size={16} color={toneColor(theme, summary.tone)} />
                      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: theme.colors.foreground,
                            fontSize: fs.base,
                            fontWeight: "500",
                          }}
                        >
                          {summary.headline}
                        </Text>
                        {summary.detail ? (
                          <Text
                            numberOfLines={1}
                            style={{
                              color: theme.colors.foregroundMuted,
                              fontSize: fs.sm,
                              fontWeight: "400",
                            }}
                          >
                            {summary.detail}
                          </Text>
                        ) : null}
                      </View>
                      {facts.checks.length > 0 ? (
                        <Icon
                          name={checksOpen ? "ChevronDown" : "ChevronRight"}
                          size={14}
                          color={theme.colors.foregroundMuted}
                        />
                      ) : null}
                    </Pressable>

                    {checksOpen && checkGroups.length > 0 ? (
                      <View
                        style={{
                          borderTopWidth: 1,
                          borderTopColor: hairline(theme),
                          paddingVertical: 4,
                        }}
                      >
                        {checkGroups.map((group) => (
                          <View key={group.status}>
                            {checkGroups.length > 1 ? (
                              <Text
                                style={{
                                  color: theme.colors.foregroundMuted,
                                  fontSize: fs.sm - 0.5,
                                  fontWeight: "500",
                                  paddingHorizontal: 14,
                                  paddingTop: 8,
                                  paddingBottom: 3,
                                }}
                              >
                                {CHECK_GROUP_LABELS[group.status]}
                              </Text>
                            ) : null}
                            {group.items.map((check, idx) => {
                              const rawUrl = check.url;
                              const resolvedUrl = /^https?:\/\//i.test(rawUrl)
                                ? rawUrl
                                : rawUrl.startsWith("/")
                                  ? `${originOf(task.url)}${rawUrl}`
                                  : "";
                              const look = CHECK[check.state];
                              return (
                                <Pressable
                                  key={`${check.name}:${idx}`}
                                  disabled={!resolvedUrl}
                                  accessibilityRole={resolvedUrl ? "button" : "text"}
                                  onPress={() => {
                                    if (resolvedUrl) void openExternalUrl(resolvedUrl);
                                  }}
                                  style={(state) => ({
                                    height: 32,
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: 8,
                                    paddingHorizontal: 14,
                                    backgroundColor:
                                      resolvedUrl && state.pressed
                                        ? pressedFill(theme)
                                        : resolvedUrl && isHovered(state)
                                          ? hoverFill(theme)
                                          : "transparent",
                                  })}
                                >
                                  <Icon
                                    name={look.icon}
                                    size={14}
                                    color={toneColor(theme, look.tone)}
                                  />
                                  <Text
                                    numberOfLines={1}
                                    style={{
                                      color: theme.colors.foreground,
                                      fontSize: fs.base - 0.5,
                                      fontWeight: "400",
                                      flexShrink: 1,
                                    }}
                                  >
                                    {check.name}
                                  </Text>
                                  {check.description ? (
                                    <Text
                                      numberOfLines={1}
                                      style={{
                                        flex: 1,
                                        color: theme.colors.foregroundMuted,
                                        fontSize: fs.sm - 0.5,
                                        fontWeight: "400",
                                      }}
                                    >
                                      {check.description}
                                    </Text>
                                  ) : (
                                    <View style={{ flex: 1 }} />
                                  )}
                                  {resolvedUrl ? (
                                    <Icon
                                      name="ExternalLink"
                                      size={12}
                                      color={theme.colors.foregroundMuted}
                                    />
                                  ) : null}
                                </Pressable>
                              );
                            })}
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                );
              })() : null}

              {/* Description — in-place editable with Markdown preview & truncation guard */}
              {editing ? (
                <View style={{ gap: 10 }}>
                  {bodyTruncated ? (
                    <>
                      <WarningBanner
                        theme={theme}
                        message="正文超过 40,000 字已被截断显示，为防止误覆盖原文，暂不支持在此修改正文；可仅保存标题，或前往 Gitea 网页编辑全文。"
                        actionLabel="在浏览器编辑"
                        onAction={() => void openExternalUrl(task.url)}
                      />
                      <View
                        style={{
                          flexDirection: "row",
                          flexWrap: "wrap",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        {!layout.compact ? (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            {typeof Shortcut === "function" ? (
                              <>
                                <Shortcut action="edit.save" />
                                <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                                  保存
                                </Text>
                                <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                                  ·
                                </Text>
                                <Shortcut action="edit.cancel" />
                                <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                                  取消
                                </Text>
                              </>
                            ) : (
                              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                                ⌘↵ 保存 · Esc 取消
                              </Text>
                            )}
                          </View>
                        ) : (
                          <View />
                        )}
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <ActionButton
                            theme={theme}
                            label="取消"
                            variant="ghost"
                            size="sm"
                            disabled={updateMutation.isPending}
                            onPress={cancelEditing}
                          />
                          <ActionButton
                            theme={theme}
                            label="保存标题"
                            variant="primary"
                            size="sm"
                            disabled={!canSave}
                            loading={updateMutation.isPending}
                            onPress={submitEdit}
                          />
                        </View>
                      </View>
                      {editError ? <ErrorBanner theme={theme} message={editError} /> : null}
                      <View style={{ paddingVertical: 2 }}>
                        <Markdown>{detail.body}</Markdown>
                      </View>
                    </>
                  ) : (
                    <>
                      <View
                        style={{
                          borderRadius: RADIUS.lg,
                          borderWidth: 1,
                          borderColor: hairline(theme),
                          backgroundColor: theme.colors.surface1,
                          overflow: "hidden",
                        }}
                      >
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            borderBottomWidth: 1,
                            borderBottomColor: hairline(theme),
                          }}
                        >
                          <SegmentedControl<"write" | "preview">
                            theme={theme}
                            size="sm"
                            value={editTab}
                            onChange={setEditTab}
                            options={[
                              { value: "write", label: "编辑" },
                              { value: "preview", label: "预览" },
                            ]}
                          />
                          {bodyDraft.length > 0 ? (
                            <ActionButton
                              theme={theme}
                              label="清空描述"
                              variant="ghost"
                              size="sm"
                              onPress={() => setBodyDraft("")}
                            />
                          ) : null}
                        </View>

                        {editTab === "write" ? (
                          <TextInput
                            ref={bodyInputRef}
                            value={bodyDraft}
                            onChangeText={(value) => {
                              setBodyDraft(value);
                              if (editError) setEditError(null);
                            }}
                            onKeyPress={handleEditorKeyPress}
                            placeholder="输入描述，支持 Markdown（留空将清空描述）…"
                            placeholderTextColor={theme.colors.foregroundMuted}
                            multiline
                            textAlignVertical="top"
                            style={{
                              minHeight: 160,
                              paddingHorizontal: 14,
                              paddingVertical: 12,
                              color: theme.colors.foreground,
                              fontSize: fs.content,
                            }}
                          />
                        ) : (
                          <View
                            style={{
                              minHeight: 160,
                              paddingHorizontal: 14,
                              paddingVertical: 12,
                            }}
                          >
                            {bodyDraft.trim() ? (
                              <Markdown>{bodyDraft}</Markdown>
                            ) : (
                              <Text
                                style={{
                                  color: theme.colors.foregroundMuted,
                                  fontSize: fs.sm,
                                  fontWeight: "400",
                                }}
                              >
                                （预览为空，保存后将清空描述）
                              </Text>
                            )}
                          </View>
                        )}

                        <View
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            borderTopWidth: 1,
                            borderTopColor: hairline(theme),
                            flexDirection: "row",
                            flexWrap: "wrap",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          {!layout.compact ? (
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                              {typeof Shortcut === "function" ? (
                                <>
                                  <Shortcut action="edit.save" />
                                  <Text
                                    style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}
                                  >
                                    保存
                                  </Text>
                                  <Text
                                    style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}
                                  >
                                    ·
                                  </Text>
                                  <Shortcut action="edit.cancel" />
                                  <Text
                                    style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}
                                  >
                                    取消
                                  </Text>
                                </>
                              ) : (
                                <Text
                                  style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}
                                >
                                  ⌘↵ 保存 · Esc 取消
                                </Text>
                              )}
                            </View>
                          ) : (
                            <View />
                          )}
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <ActionButton
                              theme={theme}
                              label="取消"
                              variant="ghost"
                              size="sm"
                              disabled={updateMutation.isPending}
                              onPress={cancelEditing}
                            />
                            <ActionButton
                              theme={theme}
                              label="保存"
                              variant="primary"
                              size="sm"
                              disabled={!canSave}
                              loading={updateMutation.isPending}
                              onPress={submitEdit}
                            />
                          </View>
                        </View>
                      </View>
                      {editError ? <ErrorBanner theme={theme} message={editError} /> : null}
                    </>
                  )}
                </View>
              ) : (
                <View style={{ gap: 6, paddingVertical: 2 }}>
                  {detail.body ? (
                    <>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <Text
                          style={{
                            color: theme.colors.foregroundMuted,
                            fontSize: fs.sm,
                            fontWeight: "500",
                          }}
                        >
                          描述
                        </Text>
                        <ActionButton
                          theme={theme}
                          icon="Pencil"
                          label="编辑"
                          variant="ghost"
                          size="sm"
                          onPress={() => startEditing(true)}
                        />
                      </View>
                      <Markdown>{detail.body}</Markdown>
                    </>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => startEditing(true)}
                      style={(state) => ({
                        alignSelf: "flex-start",
                        paddingHorizontal: 8,
                        paddingVertical: 5,
                        borderRadius: RADIUS.sm,
                        backgroundColor: state.pressed
                          ? pressedFill(theme)
                          : isHovered(state)
                            ? hoverFill(theme)
                            : "transparent",
                      })}
                    >
                      <Text
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: fs.sm,
                          fontWeight: "400",
                        }}
                      >
                        暂无描述，点击添加
                      </Text>
                    </Pressable>
                  )}
                </View>
              )}

              {/* Paseo Collapsible Activity Section */}
              {detail.hidden > 0 || detail.thread.length > 0 ? (
                <View style={{ gap: 8 }}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: activityOpen }}
                    onPress={() => setActivityOpen((open) => !open)}
                    style={(state) => ({
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 7,
                      paddingVertical: 4,
                      paddingHorizontal: 2,
                      borderRadius: 6,
                      backgroundColor: isHovered(state) ? hoverFill(theme) : "transparent",
                    })}
                  >
                    <Icon
                      name={activityOpen ? "ChevronDown" : "ChevronRight"}
                      size={14}
                      color={theme.colors.foregroundMuted}
                    />
                    <Text
                      style={{
                        color: theme.colors.foregroundMuted,
                        fontSize: fs.sm,
                        fontWeight: "500",
                      }}
                    >
                      活动
                    </Text>
                    <View style={{ flex: 1 }} />
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      {approvals > 0 ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                          <Icon
                            name="CircleCheck"
                            size={12}
                            color={theme.colors.statusSuccess}
                          />
                          <Text style={{ color: theme.colors.statusSuccess, fontSize: fs.sm }}>
                            {approvals}
                          </Text>
                        </View>
                      ) : null}
                      {changesRequested > 0 ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                          <Icon name="CircleX" size={12} color={theme.colors.statusDanger} />
                          <Text style={{ color: theme.colors.statusDanger, fontSize: fs.sm }}>
                            {changesRequested}
                          </Text>
                        </View>
                      ) : null}
                      {commentCount > 0 ? (
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                          <Icon
                            name="MessageSquare"
                            size={11}
                            color={theme.colors.foregroundMuted}
                          />
                          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                            {commentCount}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </Pressable>

                  {activityOpen ? (
                    <View style={{ gap: 8 }}>
                      {detail.hidden > 0 ? (
                        <Text
                          style={{
                            color: theme.colors.foregroundMuted,
                            fontSize: fs.sm - 0.5,
                            fontWeight: "400",
                          }}
                        >
                          更早的 {detail.hidden} 条内容请在 Gitea 查看。
                        </Text>
                      ) : null}
                      {detail.thread.map((remark) => renderActivityCard(remark))}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Paseo-Composer-Style Comment Box */}
              <View
                style={{
                  borderRadius: RADIUS.lg,
                  borderWidth: 1,
                  borderColor: hairline(theme),
                  backgroundColor: theme.colors.surface1,
                  overflow: "hidden",
                }}
              >
                <TextInput
                  value={commentText}
                  onChangeText={(value) => {
                    setCommentText(value);
                    drafts.set(itemKey, value);
                  }}
                  placeholder="添加评论，支持 Markdown…"
                  placeholderTextColor={theme.colors.foregroundMuted}
                  multiline
                  textAlignVertical="top"
                  style={{
                    minHeight: 74,
                    paddingHorizontal: 14,
                    paddingTop: 12,
                    paddingBottom: 8,
                    color: theme.colors.foreground,
                    fontSize: fs.content,
                  }}
                />
                <View
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderTopWidth: 1,
                    borderTopColor: hairline(theme),
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  {!task.merged ? (
                    <ActionButton
                      theme={theme}
                      label={task.state === "open" ? "Close" : "Reopen"}
                      variant="ghost"
                      size="sm"
                      onPress={() => setStateTarget(task.state === "open" ? "closed" : "open")}
                    />
                  ) : (
                    <View />
                  )}
                  <ActionButton
                    theme={theme}
                    label="发表评论"
                    variant={hasCommentDraft ? "primary" : "secondary"}
                    size="sm"
                    disabled={!hasCommentDraft}
                    loading={commentMutation.isPending}
                    onPress={() => commentMutation.mutate()}
                  />
                </View>
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* More Actions Modal */}
      <Modal title="更多操作" open={moreOpen} onOpenChange={setMoreOpen}>
        <Modal.Content style={{ backgroundColor: theme.colors.surface1 }}>
          <View style={{ gap: 8 }}>
            {detail ? (
              <ActionButton
                theme={theme}
                icon="Pencil"
                label="编辑标题和描述"
                onPress={() => {
                  setMoreOpen(false);
                  startEditing(false);
                }}
              />
            ) : null}
            <ActionButton
              theme={theme}
              icon="RefreshCw"
              label="刷新详情"
              onPress={() => {
                setMoreOpen(false);
                void refreshAll();
              }}
            />
            {facts?.head ? (
              <ActionButton
                theme={theme}
                icon="GitBranch"
                label={`复制分支名：${facts.head}`}
                onPress={async () => {
                  setMoreOpen(false);
                  try {
                    await copyText(facts.head);
                    toast.show("已复制分支名", { variant: "success" });
                  } catch {
                    toast.error(`无法复制。分支：${facts.head}`);
                  }
                }}
              />
            ) : null}
            <ActionButton
              theme={theme}
              icon="ExternalLink"
              label="在浏览器中打开"
              onPress={() => {
                setMoreOpen(false);
                void openExternalUrl(task.url);
              }}
            />
            <ActionButton
              theme={theme}
              icon="Copy"
              label="复制链接"
              onPress={async () => {
                setMoreOpen(false);
                try {
                  await copyText(task.url);
                  toast.show("已复制链接", { variant: "success" });
                } catch {
                  toast.error(`无法复制。网址：${task.url}`);
                }
              }}
            />
            {!task.merged ? (
              <ActionButton
                theme={theme}
                icon={task.state === "open" ? "CircleX" : "CircleDot"}
                label={
                  task.state === "open"
                    ? pull
                      ? "Close PR"
                      : "Close Issue"
                    : pull
                      ? "Reopen PR"
                      : "Reopen Issue"
                }
                variant={task.state === "open" ? "outline" : "secondary"}
                onPress={() => {
                  setMoreOpen(false);
                  setStateTarget(task.state === "open" ? "closed" : "open");
                }}
              />
            ) : null}
          </View>
        </Modal.Content>
      </Modal>

      {facts ? (
        <>
          <ReviewModal
            theme={theme}
            open={reviewOpen}
            onOpenChange={setReviewOpen}
            task={task}
            facts={facts}
            onSubmitted={() => void refreshAll()}
          />
          <MergeModal
            theme={theme}
            host={host}
            open={mergeOpen}
            onOpenChange={setMergeOpen}
            task={task}
            facts={facts}
            onMerged={() => void refreshAll()}
          />
        </>
      ) : null}

      <StartAgentModal
        theme={theme}
        host={host}
        navigation={navigation}
        open={startOpen}
        onOpenChange={setStartOpen}
        task={task}
        facts={facts}
        currentWorkspaceId={currentWorkspaceId}
        linkedWorkspaceId={resolvedLinkedWsId}
        onLaunched={() => {
          void queryClient.invalidateQueries({ queryKey: ["gitea-paseo-ws", host.id] });
        }}
      />

      {stateTarget ? (
        <ConfirmStateModal
          theme={theme}
          open={true}
          onOpenChange={(next) => !next && setStateTarget(null)}
          task={task}
          targetState={stateTarget}
          onChanged={() => void refreshAll()}
        />
      ) : null}

      {/* Metadata Pickers */}
      <SearchablePickerModal
        theme={theme}
        title="编辑 Reviewers"
        modalIcon="Users"
        itemIcon="User"
        open={editKind === "reviewers"}
        onOpenChange={(next) => !next && setEditKind(null)}
        options={(repoFactsQuery.data?.reviewers ?? [])
          .filter((u) => u.login !== task.author.login)
          .map((u) => ({ value: u.login, label: u.login, hint: u.name }))}
        selected={(facts?.reviewers ?? [])
          .filter((r) => r.verdict === "waiting" && !r.team)
          .map((r) => r.user.login)}
        many
        placeholder="搜索 Reviewer"
        onConfirm={(next) => updateReviewers.mutate(next)}
      />

      <SearchablePickerModal
        theme={theme}
        title="编辑 Assignees"
        modalIcon="Users"
        itemIcon="User"
        open={editKind === "assignees"}
        onOpenChange={(next) => !next && setEditKind(null)}
        options={(repoFactsQuery.data?.people ?? []).map((u) => ({
          value: u.login,
          label: u.login,
          hint: u.name,
        }))}
        selected={task.assignees.map((u) => u.login)}
        many
        placeholder="搜索成员"
        onConfirm={(next) => updateAssignees.mutate(next)}
      />

      <SearchablePickerModal
        theme={theme}
        title="编辑 Labels"
        modalIcon="Tag"
        open={editKind === "labels"}
        onOpenChange={(next) => !next && setEditKind(null)}
        options={(repoFactsQuery.data?.labels ?? []).map((l) => ({
          value: l.name,
          label: l.name,
          dotColor: l.color,
        }))}
        selected={task.labels.map((l) => l.name)}
        many
        placeholder="搜索 Label"
        onConfirm={(next) => updateLabels.mutate(next)}
      />
    </View>
  );
}
