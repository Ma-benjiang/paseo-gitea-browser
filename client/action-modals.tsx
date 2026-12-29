import {
  getPaseoClient,
  useHosts,
  useProjects,
  useRpc,
  useSettings,
  type PluginHostProps,
  type PluginSurfaceProps,
  type ProjectRef,
} from "@getpaseo/plugin/client";
import {
  Icon,
  Modal,
  ProjectIcon,
  ProviderIcon,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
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
  hairline,
  hoverFill,
  isHovered,
  pressedFill,
  RADIUS,
  softToneColors,
  type SemanticTone,
} from "./design";
import {
  ActionButton,
  CheckboxIndicator,
  checkSummary,
  ErrorBanner,
  fontSizes,
  RadioIndicator,
  SearchablePickerModal,
  SegmentedControl,
  shortenPath,
  stateIconName,
  stateToneColor,
  StatusPill,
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

function providerIdOf(value: string): string {
  return value.split("/")[0] || value;
}

function pathBasename(path: string | null | undefined): string {
  if (!path) return "";
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] ?? "";
}

function SelectorCard({
  theme,
  leading,
  title,
  hint,
  badge,
  badgeTone = "good",
  disabled = false,
  onPress,
}: {
  theme: Theme;
  leading: ReactNode;
  title: string;
  hint?: string;
  badge?: string;
  badgeTone?: "accent" | "good" | "muted";
  disabled?: boolean;
  onPress: () => void;
}) {
  const fs = fontSizes(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={(state) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: RADIUS.md,
        borderWidth: 1,
        borderColor: hairline(theme),
        backgroundColor: state.pressed
          ? pressedFill(theme)
          : isHovered(state)
            ? hoverFill(theme)
            : theme.colors.surface2,
        opacity: disabled ? 0.45 : 1,
      })}
    >
      {leading}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text
          numberOfLines={1}
          style={{ color: theme.colors.foreground, fontSize: fs.base, fontWeight: "500" }}
        >
          {title}
        </Text>
        {hint ? (
          <Text
            numberOfLines={1}
            ellipsizeMode="middle"
            style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm - 1 }}
          >
            {hint}
          </Text>
        ) : null}
      </View>
      {badge ? <StatusPill theme={theme} label={badge} tone={badgeTone} /> : null}
      <Icon name="ChevronDown" size={14} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
}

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
      if (!repo) throw new Error("请选择仓库。");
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
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "500" }}>
              仓库
            </Text>
            <SelectorCard
              theme={theme}
              leading={<Icon name="FolderGit2" size={16} color={theme.colors.foregroundMuted} />}
              title={repo || "选择仓库"}
              onPress={() => setPicker("repo")}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "500" }}>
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
                borderColor: hairline(theme),
                borderWidth: 1,
                borderRadius: RADIUS.sm,
                paddingHorizontal: 11,
                paddingVertical: 9,
                fontSize: fs.base,
              }}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "500" }}>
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
                minHeight: 120,
                backgroundColor: theme.colors.surface2,
                color: theme.colors.foreground,
                borderColor: hairline(theme),
                borderWidth: 1,
                borderRadius: RADIUS.sm,
                paddingHorizontal: 11,
                paddingVertical: 9,
                fontSize: fs.base,
              }}
            />
          </View>

          <View style={{ flexDirection: "row", gap: 8 }}>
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

          <View
            style={{
              flexDirection: "row",
              justifyContent: "flex-end",
              gap: 8,
              paddingTop: 8,
              borderTopWidth: 1,
              borderTopColor: hairline(theme),
            }}
          >
            <ActionButton theme={theme} label="取消" variant="ghost" onPress={() => onOpenChange(false)} />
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
        title="选择仓库"
        modalIcon="FolderGit2"
        itemIcon="FolderGit2"
        open={picker === "repo"}
        onOpenChange={(next) => !next && setPicker(null)}
        options={repos.map((name) => ({ value: name, label: name }))}
        selected={repo ? [repo] : []}
        placeholder="搜索仓库"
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

  const choices: [ReviewEvent, string, string, SemanticTone][] = [
    ["COMMENT", "Comment", "仅留下意见。", "accent"],
    ["APPROVED", "Approve", "同意 merge 这些变更。", "good"],
    ["REQUEST_CHANGES", "Request changes", "Merge 前必须先处理。", "bad"],
  ];

  return (
    <Modal title={`Review ${keyOf(task)}`} open={open} onOpenChange={onOpenChange}>
      <Modal.Content style={{ backgroundColor: theme.colors.surface1 }}>
        <View style={{ gap: 6 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "500" }}>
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
              minHeight: 108,
              backgroundColor: theme.colors.surface2,
              color: theme.colors.foreground,
              borderColor: hairline(theme),
              borderWidth: 1,
              borderRadius: RADIUS.sm,
              paddingHorizontal: 11,
              paddingVertical: 9,
              fontSize: fs.base,
            }}
          />
        </View>

        <View style={{ gap: 8 }}>
          {choices.map(([value, label, desc, tone]) => {
            const active = event === value;
            const colors = softToneColors(theme, tone);
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                onPress={() => setEvent(value)}
                style={(state) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderRadius: RADIUS.md,
                  borderWidth: 1,
                  borderColor: active ? colors.border : hairline(theme),
                  backgroundColor: active
                    ? colors.bg
                    : state.pressed
                      ? pressedFill(theme)
                      : isHovered(state)
                        ? hoverFill(theme)
                        : theme.colors.surface0,
                })}
              >
                <RadioIndicator theme={theme} selected={active} color={colors.fg} />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text
                    style={{
                      color: active ? colors.fg : theme.colors.foreground,
                      fontSize: fs.base,
                      fontWeight: "500",
                    }}
                  >
                    {label}
                  </Text>
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                    {desc}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        {error ? <ErrorBanner theme={theme} message={error} /> : null}

        <View
          style={{
            flexDirection: "row",
            justifyContent: "flex-end",
            gap: 8,
            paddingTop: 8,
            borderTopWidth: 1,
            borderTopColor: hairline(theme),
          }}
        >
          <ActionButton theme={theme} label="取消" variant="ghost" onPress={() => onOpenChange(false)} />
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
      toast.show(whenChecksSucceed ? "已设置 Auto merge" : `已合并 ${keyOf(task)}`, {
        variant: "success",
      });
      onMerged();
      onOpenChange(false);
    },
    onError: (err) => setError(errorText(err)),
  });

  const checks = checkSummary(facts.checks);
  const styles = repoFacts?.mergeStyles ?? [];
  const accentColors = softToneColors(theme, "accent");

  return (
    <Modal title={`Merge ${keyOf(task)}`} open={open} onOpenChange={onOpenChange}>
      <Modal.Content style={{ backgroundColor: theme.colors.surface1 }}>
        {/* Context Card */}
        <View
          style={{
            padding: 12,
            borderRadius: RADIUS.md,
            backgroundColor: theme.colors.surface2,
            borderWidth: 1,
            borderColor: hairline(theme),
            gap: 6,
          }}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: fs.base, fontWeight: "500" }}>
            {task.title}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <Text
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: fs.code - 1,
                fontFamily: "monospace",
              }}
            >
              {facts.head} → {facts.base}
            </Text>
            {!checks.empty ? (
              <StatusPill theme={theme} icon={checks.icon} label={checks.text} tone={checks.tone} />
            ) : null}
          </View>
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
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "500" }}>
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
                  style={(state) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    borderRadius: RADIUS.md,
                    borderWidth: 1,
                    borderColor: active ? accentColors.border : hairline(theme),
                    backgroundColor: active
                      ? accentColors.bg
                      : state.pressed
                        ? pressedFill(theme)
                        : isHovered(state)
                          ? hoverFill(theme)
                          : theme.colors.surface0,
                  })}
                >
                  <RadioIndicator theme={theme} selected={active} />
                  <Text
                    style={{
                      color: active ? theme.colors.foreground : theme.colors.foreground,
                      fontSize: fs.base,
                      fontWeight: active ? "500" : "400",
                    }}
                  >
                    {STYLE_TEXT[item]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        <View style={{ gap: 4 }}>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: whenChecksSucceed }}
            onPress={() => setWhenChecksSucceed((v) => !v)}
            style={(state) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              paddingHorizontal: 8,
              paddingVertical: 7,
              borderRadius: RADIUS.sm,
              backgroundColor: isHovered(state) ? hoverFill(theme) : "transparent",
            })}
          >
            <CheckboxIndicator theme={theme} checked={whenChecksSucceed} />
            <Text style={{ color: theme.colors.foreground, fontSize: fs.base }}>
              Auto merge（Checks 通过后自动 merge）
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: deleteBranch }}
            onPress={() => setDeleteBranch((v) => !v)}
            style={(state) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              paddingHorizontal: 8,
              paddingVertical: 7,
              borderRadius: RADIUS.sm,
              backgroundColor: isHovered(state) ? hoverFill(theme) : "transparent",
            })}
          >
            <CheckboxIndicator theme={theme} checked={deleteBranch} />
            <Text style={{ color: theme.colors.foreground, fontSize: fs.base }}>
              Merge 后删除源分支
            </Text>
          </Pressable>
        </View>

        {error ? <ErrorBanner theme={theme} message={error} /> : null}

        <View
          style={{
            flexDirection: "row",
            justifyContent: "flex-end",
            gap: 8,
            paddingTop: 8,
            borderTopWidth: 1,
            borderTopColor: hairline(theme),
          }}
        >
          <ActionButton theme={theme} label="取消" variant="ghost" onPress={() => onOpenChange(false)} />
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
        <View
          style={{
            flexDirection: "row",
            justifyContent: "flex-end",
            gap: 8,
            paddingTop: 8,
            borderTopWidth: 1,
            borderTopColor: hairline(theme),
          }}
        >
          <ActionButton theme={theme} label="取消" variant="ghost" onPress={() => onOpenChange(false)} />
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

interface PromptPreset {
  id: string;
  label: string;
  build: (task: Task, facts: PullFacts | null | undefined) => string;
}

const PR_INTENTS: PromptPreset[] = [
  {
    id: "review",
    label: "审查",
    build: (task, facts) =>
      `请审查 PR ${keyOf(task)}：${task.title}\n链接：${task.url}${
        facts ? `\n分支：${facts.head} -> ${facts.base}` : ""
      }\n\n重点检查逻辑正确性、边界条件、潜在 bug 与代码风格，给出具体改进建议。`,
  },
  {
    id: "fix",
    label: "修复",
    build: (task, facts) =>
      `请检查并修复 PR ${keyOf(task)}：${task.title}\n链接：${task.url}${
        facts ? `\n分支：${facts.head} -> ${facts.base}` : ""
      }\n\n请先查看 PR 评论与 CI 状态，定位问题并完成修复与验证。`,
  },
  {
    id: "summarize",
    label: "总结",
    build: (task, facts) =>
      `请总结 PR ${keyOf(task)}：${task.title}\n链接：${task.url}${
        facts ? `\n分支：${facts.head} -> ${facts.base}` : ""
      }\n\n概括核心改动、影响范围、风险点及建议的回归验证清单。`,
  },
];

const ISSUE_INTENTS: PromptPreset[] = [
  {
    id: "solve",
    label: "修复",
    build: (task) =>
      `请处理 Issue ${keyOf(task)}：${task.title}\n链接：${task.url}\n\n请分析问题根因，制定最小可行修改，完成实现并验证结果。`,
  },
  {
    id: "plan",
    label: "方案",
    build: (task) =>
      `请针对 Issue ${keyOf(task)}：${task.title}\n链接：${task.url}\n\n先阅读相关代码，给出清晰的实施方案、涉及文件和验证计划，暂不直接修改代码。`,
  },
  {
    id: "diagnose",
    label: "排查",
    build: (task) =>
      `请排查 Issue ${keyOf(task)}：${task.title}\n链接：${task.url}\n\n定位问题发生的根因和相关代码位置，并说明复现条件与修复建议。`,
  },
];

export function StartAgentModal({
  theme,
  host,
  navigation,
  open,
  onOpenChange,
  task,
  facts = null,
  currentWorkspaceId = null,
  linkedWorkspaceId = null,
  onLaunched,
}: {
  theme: PluginSurfaceProps["theme"];
  host: PluginSurfaceProps["host"];
  navigation?: PluginSurfaceProps["navigation"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: Task;
  facts?: PullFacts | null;
  currentWorkspaceId?: string | null;
  linkedWorkspaceId?: string | null;
  onLaunched?: () => void;
}) {
  const fs = fontSizes(theme);
  const toast = useToast();
  const hosts = useHosts();
  const queryClient = useQueryClient();
  const viewSettings = useSettings(giteaViewSettings);

  const onlineHosts = useMemo(
    () => hosts.filter((entry) => entry.status === "online"),
    [hosts],
  );

  const [selectedHostId, setSelectedHostId] = useState(host.id);
  const [mode, setMode] = useState<"workspace" | "worktree">("worktree");
  const [modeTouched, setModeTouched] = useState(false);
  const [workspaceId, setWorkspaceId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [branch, setBranch] = useState("");
  const [provider, setProvider] = useState("");
  const [customProvider, setCustomProvider] = useState("");
  const [prompt, setPrompt] = useState("");
  const [activeIntent, setActiveIntent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picker, setPicker] = useState<"host" | "workspace" | "project" | "provider" | null>(null);

  const projectRefs = useProjects({ hosts: [selectedHostId] });
  const projectRefById = useMemo(() => {
    const map = new Map<string, ProjectRef>();
    for (const ref of projectRefs) map.set(ref.id, ref);
    return map;
  }, [projectRefs]);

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
    const preferredWs = linkedWorkspaceId ?? currentWorkspaceId ?? "";
    setMode(preferredWs ? "workspace" : "worktree");
    setModeTouched(false);
    setWorkspaceId(preferredWs);
    setProjectId("");
    setPrompt(defaultAgentPrompt(task));
    setActiveIntent(null);
    setBranch(sanitizeBranchName(kindOfTask(task), task.number, task.title));
    setProvider(saved?.lastProvider ?? "");
    setCustomProvider("");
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
        client.providers
          .listAvailable()
          .catch(() => ({ providers: [] as { provider: string; available: boolean }[] })),
        client.providers.snapshot().catch(() => ({
          entries: [] as {
            provider: string;
            status: string;
            enabled?: boolean;
            label?: string;
            models?: { id: string; label: string; isDefault?: boolean; isSelectable?: boolean }[];
          }[],
        })),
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
          const ordered = [...models].sort(
            (a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)),
          );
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
    const names = [w.projectDisplayName ?? "", pathBasename(w.workspaceDirectory)].map((s) =>
      s.toLowerCase(),
    );
    return Boolean(repoLeaf) && names.includes(repoLeaf);
  };

  const sortedWorkspaces = [...workspaces].sort((a, b) => {
    const score = (w: (typeof workspaces)[number]) =>
      (w.id === linkedWorkspaceId ? 4 : 0) +
      (w.id === currentWorkspaceId ? 3 : 0) +
      (matchesWorkspace(w) ? 1 : 0);
    return score(b) - score(a);
  });
  const sortedProjects = [...gitProjects].sort(
    (a, b) => Number(matchesProject(b)) - Number(matchesProject(a)),
  );

  const effectiveMode: "workspace" | "worktree" =
    modeTouched || linkedWorkspaceId || currentWorkspaceId
      ? mode
      : sortedProjects.some(matchesProject)
        ? "worktree"
        : mode;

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

  const renderProjectLeading = (projId: string, label: string, size = 18) => {
    const ref = projectRefById.get(projId);
    if (typeof ProjectIcon === "function" && ref) {
      return <ProjectIcon project={ref} displayName={label} size={size} />;
    }
    return <Icon name="FolderGit2" size={size - 2} color={theme.colors.foregroundMuted} />;
  };

  const renderProviderLeading = (value: string, size = 18) => {
    if (typeof ProviderIcon === "function" && value) {
      return <ProviderIcon provider={providerIdOf(value)} hostId={selectedHostId} size={size} />;
    }
    return <Icon name="Bot" size={size - 2} color={theme.colors.foregroundMuted} />;
  };

  const wsBadgeOf = (ws: (typeof workspaces)[number]): { label: string; tone: "accent" | "good" | "muted" } | null => {
    if (ws.id === linkedWorkspaceId) return { label: "已关联", tone: "accent" };
    if (ws.id === currentWorkspaceId) return { label: "当前工作区", tone: "good" };
    if (matchesWorkspace(ws)) return { label: "匹配仓库", tone: "good" };
    return null;
  };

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
      if (effectiveMode === "workspace") {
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
        const safeBranch = branch.trim() || sanitizeBranchName(kind, task.number, task.title);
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
              effectiveMode === "workspace" ? `ws:${activeWorkspaceId}` : `proj:${activeProjectId}`,
            lastProvider: activeProvider,
          },
          viewSettings.revision,
        );
      }
      await queryClient.invalidateQueries({ queryKey: ["gitea-paseo-ws", host.id] });
      onLaunched?.();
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

  const intents = isPull(task) ? PR_INTENTS : ISSUE_INTENTS;
  const taskTone = stateToneColor(theme, task.merged ? "merged" : task.state === "closed" ? "closed" : task.draft ? "draft" : "open");
  const isTargetMatched =
    effectiveMode === "workspace"
      ? Boolean(selectedWorkspace && (selectedWorkspace.id === linkedWorkspaceId || selectedWorkspace.id === currentWorkspaceId || matchesWorkspace(selectedWorkspace)))
      : Boolean(selectedProject && matchesProject(selectedProject));
  const targetLabel =
    effectiveMode === "workspace"
      ? selectedWorkspace
        ? selectedWorkspace.title ||
          selectedWorkspace.name ||
          selectedWorkspace.projectDisplayName ||
          selectedWorkspace.id
        : "选择工作区"
      : selectedProject
        ? selectedProject.projectCustomName || selectedProject.projectDisplayName
        : "选择项目";

  return (
    <>
      <Modal title="交给 Paseo Agent" open={open} onOpenChange={onOpenChange}>
        <Modal.Content
          style={{ backgroundColor: theme.colors.surface1 }}
          contentContainerStyle={{ padding: 14, gap: 10 }}
        >
          {/* Compact Task Context Strip */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingHorizontal: 11,
              paddingVertical: 8,
              borderRadius: RADIUS.sm,
              backgroundColor: theme.colors.surface2,
            }}
          >
            <Icon name={stateIconName(task)} size={14} color={taskTone} />
            <Text
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: fs.sm - 1,
                fontFamily: "monospace",
              }}
            >
              #{task.number}
            </Text>
            <Text
              numberOfLines={1}
              style={{ flex: 1, color: theme.colors.foreground, fontSize: fs.sm, fontWeight: "500" }}
            >
              {task.title}
            </Text>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: fs.sm - 1,
                fontFamily: "monospace",
                maxWidth: 160,
              }}
            >
              {facts ? `${facts.head} → ${facts.base}` : task.repo}
            </Text>
          </View>

          {/* Paseo-Style Inline Config Pills Row */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            <SegmentedControl<"worktree" | "workspace">
              theme={theme}
              size="sm"
              value={effectiveMode}
              onChange={(next) => {
                setMode(next);
                setModeTouched(true);
              }}
              options={[
                { value: "worktree", label: "Worktree", icon: "GitBranch" },
                { value: "workspace", label: "现有工作区", icon: "FolderGit2" },
              ]}
            />

            <Pressable
              accessibilityRole="button"
              disabled={
                targetDataQuery.isLoading ||
                (effectiveMode === "workspace" ? workspaces.length === 0 : gitProjects.length === 0)
              }
              onPress={() => setPicker(effectiveMode === "workspace" ? "workspace" : "project")}
              style={(state) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                height: 28,
                paddingHorizontal: 10,
                borderRadius: RADIUS.pill,
                borderWidth: 1,
                borderColor: hairline(theme),
                backgroundColor: state.pressed
                  ? pressedFill(theme)
                  : isHovered(state)
                    ? hoverFill(theme)
                    : theme.colors.surface2,
                opacity: targetDataQuery.isLoading ? 0.6 : 1,
                maxWidth: 240,
              })}
            >
              {effectiveMode === "workspace"
                ? selectedWorkspace?.projectId
                  ? renderProjectLeading(
                      selectedWorkspace.projectId,
                      selectedWorkspace.projectDisplayName ?? selectedWorkspace.name ?? "",
                      15,
                    )
                  : <Icon name="FolderGit2" size={13} color={theme.colors.foregroundMuted} />
                : selectedProject
                  ? renderProjectLeading(
                      selectedProject.projectId,
                      selectedProject.projectCustomName || selectedProject.projectDisplayName,
                      15,
                    )
                  : <Icon name="FolderGit2" size={13} color={theme.colors.foregroundMuted} />}
              {isTargetMatched ? (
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
                style={{
                  color: theme.colors.foreground,
                  fontSize: fs.sm,
                  fontWeight: "500",
                  flexShrink: 1,
                }}
              >
                {targetDataQuery.isLoading ? "读取中…" : targetLabel}
              </Text>
              <Icon name="ChevronDown" size={11} color={theme.colors.foregroundMuted} />
            </Pressable>

            {onlineHosts.length > 1 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setPicker("host")}
                style={(state) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  height: 28,
                  paddingHorizontal: 10,
                  borderRadius: RADIUS.pill,
                  borderWidth: 1,
                  borderColor: hairline(theme),
                  backgroundColor: state.pressed
                    ? pressedFill(theme)
                    : isHovered(state)
                      ? hoverFill(theme)
                      : theme.colors.surface2,
                })}
              >
                <Icon name="Server" size={12} color={theme.colors.foregroundMuted} />
                <Text style={{ color: theme.colors.foreground, fontSize: fs.sm, fontWeight: "500" }}>
                  {selectedHostLabel}
                </Text>
                <Icon name="ChevronDown" size={11} color={theme.colors.foregroundMuted} />
              </Pressable>
            ) : null}
          </View>

          {targetDataQuery.isError ? (
            <ErrorBanner theme={theme} message={errorText(targetDataQuery.error)} />
          ) : null}

          {/* Inline Branch Input (worktree mode) */}
          {effectiveMode === "worktree" ? (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                height: 34,
                paddingHorizontal: 10,
                borderRadius: RADIUS.sm,
                borderWidth: 1,
                borderColor: hairline(theme),
                backgroundColor: theme.colors.surface2,
              }}
            >
              <Icon name="GitBranch" size={13} color={theme.colors.foregroundMuted} />
              <TextInput
                value={branch}
                onChangeText={setBranch}
                placeholder="新分支名（例如 pr-42-fix）"
                placeholderTextColor={theme.colors.foregroundMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={{
                  flex: 1,
                  color: theme.colors.foreground,
                  fontSize: fs.code - 0.5,
                  fontFamily: "monospace",
                  paddingVertical: 2,
                  minWidth: 0,
                }}
              />
              {facts?.head && branch !== facts.head ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setBranch(facts.head)}
                  style={(state) => ({
                    paddingHorizontal: 6,
                    paddingVertical: 2,
                    borderRadius: 5,
                    backgroundColor: isHovered(state) ? hoverFill(theme) : "transparent",
                  })}
                >
                  <Text
                    style={{
                      color: theme.colors.accent,
                      fontSize: fs.sm - 1,
                      fontWeight: "500",
                    }}
                  >
                    使用 PR 分支
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* Unified Paseo Composer Box */}
          <View
            style={{
              borderRadius: RADIUS.lg,
              borderWidth: 1,
              borderColor: hairline(theme),
              backgroundColor: theme.colors.surface0,
              overflow: "hidden",
            }}
          >
            <TextInput
              value={prompt}
              onChangeText={(text) => {
                setPrompt(text);
                if (activeIntent) setActiveIntent(null);
              }}
              placeholder="输入给 Agent 的指示…"
              placeholderTextColor={theme.colors.foregroundMuted}
              multiline
              textAlignVertical="top"
              style={{
                minHeight: 112,
                paddingHorizontal: 13,
                paddingTop: 11,
                paddingBottom: 8,
                color: theme.colors.foreground,
                fontSize: fs.content,
              }}
            />

            {/* Integrated Composer Footer Bar */}
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 9,
                paddingVertical: 8,
                borderTopWidth: 1,
                borderTopColor: hairline(theme),
              }}
            >
              {providerOptions.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setPicker("provider")}
                  style={(state) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 5,
                    paddingHorizontal: 8,
                    paddingVertical: 5,
                    borderRadius: 6,
                    backgroundColor: state.pressed
                      ? pressedFill(theme)
                      : isHovered(state)
                        ? hoverFill(theme)
                        : "transparent",
                    maxWidth: 210,
                  })}
                >
                  {renderProviderLeading(activeProvider, 15)}
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.foreground,
                      fontSize: fs.sm - 1,
                      fontWeight: "500",
                      flexShrink: 1,
                    }}
                  >
                    {selectedProviderOption?.label ?? (activeProvider || "选择模型")}
                  </Text>
                  <Icon name="ChevronDown" size={11} color={theme.colors.foregroundMuted} />
                </Pressable>
              ) : (
                <TextInput
                  value={customProvider}
                  onChangeText={setCustomProvider}
                  placeholder="codex/gpt-5.4"
                  placeholderTextColor={theme.colors.foregroundMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={{
                    minWidth: 120,
                    color: theme.colors.foreground,
                    fontSize: fs.sm,
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: 6,
                    backgroundColor: theme.colors.surface2,
                  }}
                />
              )}

              <View
                style={{
                  width: 1,
                  height: 14,
                  backgroundColor: hairline(theme),
                }}
              />

              {intents.map((intent) => {
                const active = activeIntent === intent.id;
                return (
                  <Pressable
                    key={intent.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      setActiveIntent(intent.id);
                      setPrompt(intent.build(task, facts));
                    }}
                    style={(state) => ({
                      paddingHorizontal: 7,
                      paddingVertical: 4,
                      borderRadius: 6,
                      backgroundColor: active
                        ? theme.colors.surface2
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
                      {intent.label}
                    </Text>
                  </Pressable>
                );
              })}

              <View style={{ flex: 1, minWidth: 6 }} />

              <ActionButton
                theme={theme}
                label="启动 Agent"
                icon="Sparkles"
                variant="primary"
                size="sm"
                loading={launchMutation.isPending}
                disabled={onlineHosts.length === 0 || targetDataQuery.isLoading}
                onPress={() => {
                  setError(null);
                  launchMutation.mutate();
                }}
              />
            </View>
          </View>

          {error ? <ErrorBanner theme={theme} message={error} /> : null}
        </Modal.Content>
      </Modal>

      {onlineHosts.length > 1 ? (
        <SearchablePickerModal
          theme={theme}
          title="选择目标宿主机"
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
      ) : null}

      <SearchablePickerModal
        theme={theme}
        title="选择工作区"
        modalIcon="FolderGit2"
        itemIcon="FolderGit2"
        open={picker === "workspace"}
        onOpenChange={(next) => !next && setPicker(null)}
        options={sortedWorkspaces.map((ws) => {
          const b = wsBadgeOf(ws);
          return {
            value: ws.id,
            label: ws.title || ws.name || ws.projectDisplayName || ws.id,
            hint: ws.branch
              ? `${ws.branch}${ws.workspaceDirectory ? ` · ${shortenPath(ws.workspaceDirectory)}` : ""}`
              : ws.workspaceDirectory
                ? shortenPath(ws.workspaceDirectory)
                : undefined,
            badge: b?.label,
            badgeTone: b?.tone,
          };
        })}
        selected={activeWorkspaceId ? [activeWorkspaceId] : []}
        placeholder="搜索工作区"
        renderLeading={(item) => {
          const ws = sortedWorkspaces.find((entry) => entry.id === item.value);
          if (ws?.projectId) {
            return renderProjectLeading(ws.projectId, item.label, 18);
          }
          return <Icon name="FolderGit2" size={16} color={theme.colors.foregroundMuted} />;
        }}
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
          badgeTone: matchesProject(p) ? ("good" as const) : undefined,
        }))}
        selected={activeProjectId ? [activeProjectId] : []}
        placeholder="搜索项目"
        renderLeading={(item) => renderProjectLeading(item.value, item.label, 18)}
        onConfirm={([next]) => next && setProjectId(next)}
      />

      <SearchablePickerModal
        theme={theme}
        title="选择 Provider / Model"
        modalIcon="Bot"
        itemIcon="Bot"
        open={picker === "provider"}
        onOpenChange={(next) => !next && setPicker(null)}
        options={providerOptions.map((opt) => ({
          ...opt,
          badgeTone: opt.badge ? ("muted" as const) : undefined,
        }))}
        selected={activeProvider ? [activeProvider] : []}
        placeholder="搜索 Provider 或模型"
        renderLeading={(item) => renderProviderLeading(item.value, 18)}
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
