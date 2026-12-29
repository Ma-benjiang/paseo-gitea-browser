import { openExternalUrl, useRpc, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  copyText,
  Icon,
  Markdown,
  Modal,
  ScrollView,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { isPull, keyOf } from "../shared/helpers";
import {
  commentRpc,
  repoFactsRpc,
  setAssigneesRpc,
  setLabelsRpc,
  setReviewersRpc,
  taskRpc,
  type PullFacts,
  type Remark,
  type Task,
  type TaskDetail,
} from "../shared/protocol";
import { errorText, giteaKeys, unwrapResult } from "./api";
import { ConfirmStateModal, MergeModal, ReviewModal, StartAgentModal } from "./action-modals";
import {
  ActionButton,
  CHECK,
  checkSummary,
  EmptyState,
  ErrorBanner,
  fontSizes,
  fullTime,
  LabelChip,
  mergeSummary,
  relativeTime,
  SearchablePickerModal,
  SkeletonList,
  StateBadge,
  toneColor,
  UserAvatar,
  VERDICT,
} from "./ui-parts";

export type DetailTab = "talk" | "checks";
const drafts = new Map<string, string>();

function originOf(url: string): string {
  const match = /^(https?:\/\/[^/]+)/i.exec(url);
  return match ? match[1] : "";
}

export function DetailView({
  theme,
  host,
  layout,
  navigation,
  initialTask,
  initialTab = "talk",
  onBack,
  onChanged,
}: PluginSurfaceProps & {
  initialTask: Task;
  initialTab?: DetailTab;
  onBack: () => void;
  onChanged: () => void;
}) {
  const fs = fontSizes(theme);
  const toast = useToast();
  const queryClient = useQueryClient();

  const fetchTask = useRpc(taskRpc);
  const fetchRepoFacts = useRpc(repoFactsRpc);
  const submitComment = useRpc(commentRpc);
  const saveLabels = useRpc(setLabelsRpc);
  const saveAssignees = useRpc(setAssigneesRpc);
  const saveReviewers = useRpc(setReviewersRpc);

  const [tab, setTab] = useState<DetailTab>(initialTab);
  const [commentText, setCommentText] = useState(() => drafts.get(keyOf(initialTask)) ?? "");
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
      unwrapResult(
        await fetchTask({ kind, repo: initialTask.repo, number: initialTask.number }),
      ),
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
      toast.show("已提交 Comment", { variant: "success" });
      await refreshAll();
    },
    onError: (err) => toast.error(errorText(err)),
  });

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

  const checksSummary = facts ? checkSummary(facts.checks) : null;
  const tabItems: { id: DetailTab; label: string; icon: string; count?: string }[] = pull
    ? [
        { id: "talk", label: "Conversation", icon: "MessageSquare" },
        {
          id: "checks",
          label: "Checks",
          icon: "ListChecks",
          count: facts ? String(facts.checks.length) : undefined,
        },
      ]
    : [{ id: "talk", label: "Conversation", icon: "MessageSquare" }];

  const renderRemark = (remark: Pick<Remark, "key" | "author" | "at" | "body" | "verdict" | "place">, emptyLabel = "") => {
    const verdict = remark.verdict ? VERDICT[remark.verdict] : null;
    return (
      <View
        key={remark.key}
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
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.border,
            backgroundColor: theme.colors.surface2,
          }}
        >
          <UserAvatar theme={theme} hostId={host.id} user={remark.author} size={20} />
          <Text style={{ color: theme.colors.foreground, fontSize: fs.sm, fontWeight: "600" }}>
            {remark.author.login}
          </Text>
          {verdict ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Icon name={verdict.icon} size={12} color={toneColor(theme, verdict.tone)} />
              <Text style={{ color: toneColor(theme, verdict.tone), fontSize: fs.sm, fontWeight: "600" }}>
                {verdict.text}
              </Text>
            </View>
          ) : null}
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
            {relativeTime(remark.at)}
          </Text>
          {remark.place ? (
            <View
              style={{
                paddingHorizontal: 6,
                paddingVertical: 1,
                borderRadius: 4,
                backgroundColor: theme.colors.surface0,
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            >
              <Text
                numberOfLines={1}
                style={{ color: theme.colors.foregroundMuted, fontSize: fs.code - 1, fontFamily: "monospace" }}
              >
                {remark.place}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={{ padding: 12 }}>
          {remark.body ? (
            <Markdown>{remark.body}</Markdown>
          ) : emptyLabel ? (
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>{emptyLabel}</Text>
          ) : null}
        </View>
      </View>
    );
  };

  const renderMetaPill = (
    title: string,
    content: React.ReactNode,
    onPress?: () => void,
    showEditIcon = Boolean(onPress),
  ) => {
    const inner = (
      <>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "600" }}>
          {title}
        </Text>
        {content}
        {showEditIcon ? (
          <Icon name="Pencil" size={12} color={theme.colors.foregroundMuted} />
        ) : null}
      </>
    );
    const baseStyle = {
      flexDirection: "row" as const,
      flexWrap: "wrap" as const,
      alignItems: "center" as const,
      gap: 6,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 7,
    };
    if (onPress) {
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title}
          onPress={onPress}
          style={({ pressed }) => [
            baseStyle,
            { backgroundColor: pressed ? theme.colors.surface2 : "transparent" },
          ]}
        >
          {inner}
        </Pressable>
      );
    }
    return <View style={baseStyle}>{inner}</View>;
  };

  const metaBarNode = detail ? (
    <View
      style={{
        width: "100%",
        borderRadius: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        paddingHorizontal: 12,
        paddingVertical: 10,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        columnGap: 14,
        rowGap: 8,
      }}
    >
      {facts
        ? renderMetaPill(
            "Reviewers",
            facts.reviewers.length > 0 ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                {facts.reviewers.map((entry) => (
                  <View
                    key={`${entry.team ? "t" : "u"}:${entry.user.login}`}
                    style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                  >
                    <UserAvatar theme={theme} hostId={host.id} user={entry.user} size={18} />
                    <Text
                      numberOfLines={1}
                      style={{ color: theme.colors.foreground, fontSize: fs.sm }}
                    >
                      {entry.user.login}
                    </Text>
                    <Icon
                      name={VERDICT[entry.verdict].icon}
                      size={13}
                      color={toneColor(theme, VERDICT[entry.verdict].tone)}
                    />
                  </View>
                ))}
              </View>
            ) : (
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>无</Text>
            ),
            () => setEditKind("reviewers"),
          )
        : null}

      {renderMetaPill(
        "Assignees",
        task.assignees.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            {task.assignees.map((user) => (
              <View key={user.login} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <UserAvatar theme={theme} hostId={host.id} user={user} size={18} />
                <Text numberOfLines={1} style={{ color: theme.colors.foreground, fontSize: fs.sm }}>
                  {user.login}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>无</Text>
        ),
        () => setEditKind("assignees"),
      )}

      {renderMetaPill(
        "Labels",
        task.labels.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {task.labels.map((label) => (
              <LabelChip key={label.name} theme={theme} label={label} />
            ))}
          </View>
        ) : (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>无</Text>
        ),
        () => setEditKind("labels"),
      )}

      {detail.milestone
        ? renderMetaPill(
            "Milestone",
            <Text style={{ color: theme.colors.foreground, fontSize: fs.sm }}>
              {detail.milestone}
            </Text>,
          )
        : null}

      {facts && checksSummary && facts.checks.length > 0
        ? renderMetaPill(
            "Checks",
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Icon
                name={checksSummary.icon}
                size={13}
                color={toneColor(theme, checksSummary.tone)}
              />
              <Text
                style={{
                  color: toneColor(theme, checksSummary.tone),
                  fontSize: fs.sm,
                  fontWeight: "600",
                }}
              >
                {checksSummary.text}
              </Text>
            </View>,
            () => setTab("checks"),
            false,
          )
        : null}
    </View>
  ) : null;

  const mergeBoxNode =
    facts && task.state === "open"
      ? (() => {
          const state = mergeSummary(task, facts);
          const checks = checkSummary(facts.checks);
          return (
            <View
              style={{
                borderRadius: 10,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface1,
                padding: 14,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Icon name={checks.icon} size={15} color={toneColor(theme, checks.tone)} />
                <Text style={{ color: toneColor(theme, checks.tone), fontSize: fs.sm, fontWeight: "600" }}>
                  Checks：{checks.text}
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Icon
                  name={state.ready ? "CircleCheck" : "TriangleAlert"}
                  size={15}
                  color={toneColor(theme, state.tone)}
                />
                <Text style={{ flex: 1, color: toneColor(theme, state.tone), fontSize: fs.sm }}>
                  {state.ready
                    ? "这个 branch 没有 conflict，可以 merge。"
                    : task.draft
                      ? "Draft 不能 merge。"
                      : "Gitea 返回当前无法 merge，可能有 conflict 或 Checks 仍在运行。"}
                </Text>
              </View>
              <View style={{ flexDirection: "row" }}>
                <ActionButton
                  theme={theme}
                  label="Merge"
                  icon="GitMerge"
                  afterIcon="ChevronDown"
                  variant={state.ready ? "primary" : "outline"}
                  disabled={!state.ready}
                  onPress={() => setMergeOpen(true)}
                />
              </View>
            </View>
          );
        })()
      : null;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      {/* Top Bar */}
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
        <ActionButton
          theme={theme}
          icon="ArrowLeft"
          label={layout.compact ? undefined : pull ? "Pull requests" : "Issues"}
          variant="ghost"
          size="sm"
          accessibilityLabel="返回列表"
          onPress={onBack}
        />
        <Text
          numberOfLines={1}
          style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: fs.sm }}
        >
          {itemKey}
        </Text>
        <ActionButton
          theme={theme}
          icon="RefreshCw"
          variant="ghost"
          size="sm"
          accessibilityLabel="刷新"
          loading={detailQuery.isFetching}
          onPress={() => void refreshAll()}
        />
        {facts && task.state === "open" ? (
          <ActionButton
            theme={theme}
            icon="MessageSquare"
            label="Review"
            size="sm"
            onPress={() => setReviewOpen(true)}
          />
        ) : null}
        <ActionButton
          theme={theme}
          label="开始"
          afterIcon="ArrowRight"
          variant="primary"
          size="sm"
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

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding: layout.compact ? 12 : 20,
          gap: 14,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Title & Meta Header */}
        <View style={{ gap: 8 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: fs.xl, fontWeight: "700" }}>
            {task.title}{" "}
            <Text style={{ color: theme.colors.foregroundMuted, fontWeight: "400" }}>
              #{task.number}
            </Text>
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <StateBadge theme={theme} task={task} />
            <UserAvatar theme={theme} hostId={host.id} user={task.author} size={18} />
            <Text style={{ color: theme.colors.foreground, fontSize: fs.sm, fontWeight: "500" }}>
              {task.author.login}
            </Text>
            {facts ? (
              <>
                <View
                  style={{
                    paddingHorizontal: 6,
                    paddingVertical: 1,
                    borderRadius: 4,
                    backgroundColor: theme.colors.surface2,
                  }}
                >
                  <Text style={{ color: theme.colors.foreground, fontSize: fs.code - 1, fontFamily: "monospace" }}>
                    {facts.base} ← {facts.head}
                  </Text>
                </View>
                {facts.additions > 0 || facts.deletions > 0 ? (
                  <>
                    <Text style={{ color: theme.colors.statusSuccess, fontSize: fs.sm, fontWeight: "600" }}>
                      +{facts.additions}
                    </Text>
                    <Text style={{ color: theme.colors.statusDanger, fontSize: fs.sm, fontWeight: "600" }}>
                      −{facts.deletions}
                    </Text>
                  </>
                ) : null}
              </>
            ) : null}
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
              更新于 {relativeTime(task.updatedAt)}（{fullTime(task.updatedAt)}）
            </Text>
          </View>
        </View>

        {/* Sub Tabs */}
        <ScrollView
          horizontal
          style={{ flexGrow: 0, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}
          contentContainerStyle={{ gap: 6, paddingBottom: 8 }}
        >
          {tabItems.map((entry) => {
            const active = tab === entry.id;
            return (
              <Pressable
                key={entry.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setTab(entry.id)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 7,
                  backgroundColor: active ? theme.colors.surface2 : "transparent",
                }}
              >
                <Icon
                  name={entry.icon}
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
                  {entry.label}
                </Text>
                {entry.count ? (
                  <View
                    style={{
                      paddingHorizontal: 6,
                      paddingVertical: 1,
                      borderRadius: 999,
                      backgroundColor:
                        entry.id === "checks" && checksSummary?.tone === "bad"
                          ? theme.colors.statusDanger
                          : theme.colors.surface1,
                    }}
                  >
                    <Text
                      style={{
                        color:
                          entry.id === "checks" && checksSummary?.tone === "bad"
                            ? theme.colors.surface0
                            : theme.colors.foregroundMuted,
                        fontSize: fs.sm - 1,
                        fontWeight: "600",
                      }}
                    >
                      {entry.count}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Body */}
        {detailQuery.isLoading && !detail ? (
          <SkeletonList theme={theme} rows={4} />
        ) : detailQuery.isError && !detail ? (
          <ErrorBanner
            theme={theme}
            message={errorText(detailQuery.error)}
            onRetry={() => void detailQuery.refetch()}
          />
        ) : tab === "checks" && facts ? (
          facts.checks.length === 0 ? (
            <EmptyState
              theme={theme}
              icon="ListChecks"
              title="没有 Checks"
              description="这个 commit 没有报告任何状态。"
            />
          ) : (
            <View style={{ gap: 8 }}>
              {facts.checks.map((check, idx) => {
                const rawUrl = check.url;
                const resolvedUrl = /^https?:\/\//i.test(rawUrl)
                  ? rawUrl
                  : rawUrl.startsWith("/")
                    ? `${originOf(task.url)}${rawUrl}`
                    : "";
                const look = CHECK[check.state];
                return (
                  <View
                    key={`${check.name}:${idx}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      padding: 12,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      backgroundColor: theme.colors.surface1,
                    }}
                  >
                    <Icon name={look.icon} size={16} color={toneColor(theme, look.tone)} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ color: theme.colors.foreground, fontSize: fs.base, fontWeight: "600" }}>
                        {check.name}
                      </Text>
                      <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                        {check.description || look.text}
                      </Text>
                    </View>
                    {resolvedUrl ? (
                      <ActionButton
                        theme={theme}
                        label="详细信息"
                        afterIcon="ExternalLink"
                        variant="ghost"
                        size="sm"
                        onPress={() => void openExternalUrl(resolvedUrl)}
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>
          )
        ) : detail ? (
          <View style={{ width: "100%", gap: 12 }}>
            {metaBarNode}
            {renderRemark(
              {
                key: "op",
                author: task.author,
                at: detail.createdAt,
                body: detail.body,
                verdict: null,
                place: null,
              },
              "没有说明。",
            )}
            {detail.hidden > 0 ? (
              <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                更早的 {detail.hidden} 条内容请在 Gitea 查看。
              </Text>
            ) : null}
            {detail.thread.map((remark) => renderRemark(remark))}
            {mergeBoxNode}

            {/* Comment Composer */}
            <View
              style={{
                borderRadius: 10,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface1,
                padding: 12,
                gap: 10,
              }}
            >
              <TextInput
                value={commentText}
                onChangeText={(value) => {
                  setCommentText(value);
                  drafts.set(itemKey, value);
                }}
                placeholder="Comment（支持 Markdown）"
                placeholderTextColor={theme.colors.foregroundMuted}
                multiline
                textAlignVertical="top"
                style={{
                  minHeight: 96,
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
              <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
                {!task.merged ? (
                  <ActionButton
                    theme={theme}
                    label={task.state === "open" ? "Close" : "Reopen"}
                    onPress={() => setStateTarget(task.state === "open" ? "closed" : "open")}
                  />
                ) : null}
                <ActionButton
                  theme={theme}
                  label="Comment"
                  variant="primary"
                  disabled={!commentText.trim()}
                  loading={commentMutation.isPending}
                  onPress={() => commentMutation.mutate()}
                />
              </View>
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* More Actions Modal */}
      <Modal title="更多操作" open={moreOpen} onOpenChange={setMoreOpen}>
        <Modal.Content style={{ backgroundColor: theme.colors.surface1 }}>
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
              label={task.state === "open" ? (pull ? "Close PR" : "Close Issue") : pull ? "Reopen PR" : "Reopen Issue"}
              variant={task.state === "open" ? "danger" : "outline"}
              onPress={() => {
                setMoreOpen(false);
                setStateTarget(task.state === "open" ? "closed" : "open");
              }}
            />
          ) : null}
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
