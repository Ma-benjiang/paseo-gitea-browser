import { useRpc, type PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { isPull, TONE_TEXT, toneOf, type Tone } from "../shared/helpers";
import {
  avatarRpc,
  type Check,
  type CheckState,
  type Label,
  type PullFacts,
  type Reviewer,
  type Task,
  type User,
  type Verdict,
} from "../shared/protocol";
import { avatarQueue, giteaKeys, unwrapResult } from "./api";

type Theme = PluginHostProps["theme"];

export function fontSizes(theme: Theme) {
  return {
    sm: theme.fontSize?.sm ?? 12,
    base: theme.fontSize?.base ?? 14,
    lg: theme.fontSize?.lg ?? 16,
    xl: theme.fontSize?.xl ?? 20,
    content: theme.fontSize?.content ?? theme.fontSize?.base ?? 14,
    code: theme.fontSize?.code ?? 12,
  };
}

export function toneColor(theme: Theme, tone: "default" | "good" | "bad" | "warn" | "muted" | "accent"): string {
  switch (tone) {
    case "good":
      return theme.colors.statusSuccess;
    case "bad":
      return theme.colors.statusDanger;
    case "warn":
      return theme.colors.statusWarning;
    case "muted":
      return theme.colors.foregroundMuted;
    case "accent":
      return theme.colors.accent;
    default:
      return theme.colors.foreground;
  }
}

export function stateToneColor(theme: Theme, tone: Tone): string {
  switch (tone) {
    case "open":
      return theme.colors.statusSuccess;
    case "merged":
      return theme.colors.accent;
    case "closed":
      return theme.colors.statusDanger;
    case "draft":
      return theme.colors.foregroundMuted;
  }
}

export function stateIconName(task: Pick<Task, "merged" | "state" | "draft" | "url">): string {
  const tone = toneOf(task);
  if (!isPull(task)) return tone === "open" ? "CircleDot" : "CircleCheck";
  return tone === "merged" ? "GitMerge" : tone === "draft" ? "GitPullRequestDraft" : "GitPullRequest";
}

export function fullTime(at: number): string {
  if (!Number.isFinite(at)) return "";
  try {
    return new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return new Date(at).toISOString().slice(0, 16).replace("T", " ");
  }
}

export function relativeTime(at: number, now = Date.now()): string {
  if (!Number.isFinite(at)) return "";
  const seconds = Math.round((at - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return "刚刚";
  const units: [number, string][] = [
    [31_536_000, "年"],
    [2_592_000, "个月"],
    [86_400, "天"],
    [3_600, "小时"],
    [60, "分钟"],
  ];
  const [size, label] = units.find(([length]) => abs >= length) ?? [60, "分钟"];
  const count = Math.max(1, Math.trunc(abs / size));
  return seconds <= 0 ? `${count} ${label}前` : `${count} ${label}后`;
}

export const VERDICT: Record<Verdict, { text: string; icon: string; tone: "good" | "bad" | "muted" | "warn" }> = {
  approved: { text: "Approved", icon: "CircleCheck", tone: "good" },
  changes: { text: "Changes requested", icon: "CircleX", tone: "bad" },
  commented: { text: "Commented", icon: "MessageSquare", tone: "muted" },
  waiting: { text: "Review pending", icon: "Clock", tone: "warn" },
};

export function reviewSummary(reviewers: Reviewer[]): {
  text: string;
  tone: "good" | "bad" | "muted" | "warn";
  icon: string;
} {
  const has = (verdict: Verdict) => reviewers.some((entry) => entry.verdict === verdict);
  const verdict: Verdict | null = has("changes")
    ? "changes"
    : has("waiting")
      ? "waiting"
      : has("approved")
        ? "approved"
        : has("commented")
          ? "commented"
          : null;
  return verdict ? VERDICT[verdict] : { text: "无", tone: "muted", icon: "CircleMinus" };
}

export const CHECK: Record<CheckState, { text: string; icon: string; tone: "good" | "bad" | "warn" | "muted" }> = {
  success: { text: "Passed", icon: "CircleCheck", tone: "good" },
  failure: { text: "Failed", icon: "CircleX", tone: "bad" },
  pending: { text: "Running", icon: "Clock", tone: "warn" },
  skipped: { text: "Skipped", icon: "CircleMinus", tone: "muted" },
};

export function checkSummary(checks: Check[]): {
  text: string;
  icon: string;
  tone: "good" | "bad" | "warn" | "muted";
} {
  const count = (state: CheckState) => checks.filter((check) => check.state === state).length;
  if (checks.length === 0) return { text: "无", icon: "CircleMinus", tone: "muted" };
  if (count("failure")) return { ...CHECK.failure, text: `${count("failure")} failed` };
  if (count("pending")) return { ...CHECK.pending, text: `${count("pending")} running` };
  return { ...CHECK.success, text: `${count("success")} passed` };
}

export function mergeSummary(
  task: Pick<Task, "merged" | "state" | "draft">,
  facts: PullFacts,
): { text: string; tone: "good" | "warn" | "bad" | "muted" | "accent"; ready: boolean } {
  const tone = toneOf(task);
  if (tone === "merged") return { text: TONE_TEXT.merged, tone: "accent", ready: false };
  if (tone === "closed") return { text: TONE_TEXT.closed, tone: "bad", ready: false };
  if (tone === "draft") return { text: "Draft", tone: "muted", ready: false };
  return facts.mergeable
    ? { text: "Mergeable", tone: "good", ready: true }
    : { text: "Not mergeable", tone: "warn", ready: false };
}

export function ActionButton({
  theme,
  label,
  icon,
  afterIcon,
  variant = "outline",
  size = "md",
  disabled = false,
  loading = false,
  accessibilityLabel,
  onPress,
  style,
}: {
  theme: Theme;
  label?: string;
  icon?: string;
  afterIcon?: string;
  variant?: "primary" | "outline" | "ghost" | "danger";
  size?: "sm" | "md";
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const fs = fontSizes(theme);
  const bg =
    variant === "primary"
      ? theme.colors.accent
      : variant === "danger"
        ? theme.colors.statusDanger
        : variant === "outline"
          ? theme.colors.surface2
          : "transparent";
  const fg =
    variant === "primary"
      ? theme.colors.accentForeground
      : variant === "danger"
        ? theme.colors.surface0
        : theme.colors.foreground;
  const borderColor =
    variant === "outline" ? theme.colors.border : "transparent";
  const isIconOnly = !label;
  const height = size === "sm" ? 28 : 34;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: height,
          minWidth: isIconOnly ? height : undefined,
          paddingHorizontal: isIconOnly ? 6 : size === "sm" ? 9 : 12,
          borderRadius: 7,
          backgroundColor: bg,
          borderWidth: variant === "outline" ? 1 : 0,
          borderColor,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : icon ? (
        <Icon name={icon} size={size === "sm" ? 13 : 15} color={fg} />
      ) : null}
      {label ? (
        <Text
          numberOfLines={1}
          style={{
            color: fg,
            fontSize: size === "sm" ? fs.sm : fs.base,
            fontWeight: variant === "primary" || variant === "danger" ? "600" : "500",
          }}
        >
          {label}
        </Text>
      ) : null}
      {afterIcon && !loading ? (
        <Icon name={afterIcon} size={12} color={fg} />
      ) : null}
    </Pressable>
  );
}

export function StateBadge({
  theme,
  task,
}: {
  theme: Theme;
  task: Pick<Task, "merged" | "state" | "draft" | "url">;
}) {
  const fs = fontSizes(theme);
  const tone = toneOf(task);
  const color = stateToneColor(theme, tone);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 999,
        backgroundColor: theme.colors.surface2,
        borderWidth: 1,
        borderColor: color,
      }}
    >
      <Icon name={stateIconName(task)} size={12} color={color} />
      <Text style={{ color, fontSize: fs.sm, fontWeight: "600" }}>{TONE_TEXT[tone]}</Text>
    </View>
  );
}

function labelColors(color: string, theme: Theme): { bg: string; fg: string; border: string } {
  const hex = color.replace(/^#/, "");
  if (/^[0-9a-f]{6}$/i.test(hex)) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const bright = r * 0.299 + g * 0.587 + b * 0.114 > 150;
    return {
      bg: `#${hex}`,
      fg: bright ? "#1b1c1d" : "#ffffff",
      border: `#${hex}`,
    };
  }
  return {
    bg: theme.colors.surface2,
    fg: theme.colors.foreground,
    border: theme.colors.border,
  };
}

export function LabelChip({ theme, label }: { theme: Theme; label: Label }) {
  const fs = fontSizes(theme);
  const colors = labelColors(label.color, theme);
  return (
    <View
      style={{
        paddingHorizontal: 7,
        paddingVertical: 1,
        borderRadius: 999,
        backgroundColor: colors.bg,
        borderWidth: 1,
        borderColor: colors.border,
        maxWidth: 150,
      }}
    >
      <Text numberOfLines={1} style={{ color: colors.fg, fontSize: fs.sm - 1, fontWeight: "500" }}>
        {label.name}
      </Text>
    </View>
  );
}

export function UserAvatar({
  theme,
  hostId,
  user,
  size = 20,
}: {
  theme: Theme;
  hostId: string;
  user: User;
  size?: number;
}) {
  const fetchAvatar = useRpc(avatarRpc);
  const query = useQuery({
    queryKey: giteaKeys.avatar(hostId, user.avatar),
    queryFn: () => avatarQueue(async () => unwrapResult(await fetchAvatar({ url: user.avatar }))),
    enabled: Boolean(user.avatar),
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    retry: false,
  });

  if (query.data) {
    return (
      <Image
        source={{ uri: query.data }}
        accessibilityLabel={user.login}
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: theme.colors.surface2,
        }}
      />
    );
  }

  return (
    <View
      accessibilityLabel={user.login}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: theme.colors.surface2,
        borderWidth: 1,
        borderColor: theme.colors.border,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text
        style={{
          color: theme.colors.foregroundMuted,
          fontSize: Math.max(9, Math.floor(size * 0.52)),
          fontWeight: "600",
        }}
      >
        {(user.login || "?").slice(0, 1).toUpperCase()}
      </Text>
    </View>
  );
}

export function AvatarStack({
  theme,
  hostId,
  users,
  size = 18,
}: {
  theme: Theme;
  hostId: string;
  users: User[];
  size?: number;
}) {
  const fs = fontSizes(theme);
  if (users.length === 0) return null;
  const shown = users.slice(0, 4);
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      {shown.map((user, index) => (
        <View key={user.login} style={{ marginLeft: index === 0 ? 0 : -5 }}>
          <UserAvatar theme={theme} hostId={hostId} user={user} size={size} />
        </View>
      ))}
      {users.length > 4 ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, marginLeft: 4 }}>
          +{users.length - 4}
        </Text>
      ) : null}
    </View>
  );
}

export function ErrorBanner({
  theme,
  message,
  onRetry,
  actionLabel = "重试",
}: {
  theme: Theme;
  message: string;
  onRetry?: () => void;
  actionLabel?: string;
}) {
  const fs = fontSizes(theme);
  return (
    <View
      accessibilityRole="alert"
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        padding: 12,
        borderRadius: 8,
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.statusDanger,
      }}
    >
      <Icon name="TriangleAlert" size={16} color={theme.colors.statusDanger} />
      <Text style={{ flex: 1, color: theme.colors.statusDanger, fontSize: fs.sm }}>{message}</Text>
      {onRetry ? (
        <ActionButton theme={theme} label={actionLabel} size="sm" onPress={onRetry} />
      ) : null}
    </View>
  );
}

export function WarningBanner({
  theme,
  message,
  actionLabel,
  onAction,
}: {
  theme: Theme;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const fs = fontSizes(theme);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        padding: 12,
        borderRadius: 8,
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.statusWarning,
      }}
    >
      <Icon name="TriangleAlert" size={16} color={theme.colors.statusWarning} />
      <Text style={{ flex: 1, color: theme.colors.statusWarning, fontSize: fs.sm }}>{message}</Text>
      {actionLabel && onAction ? (
        <ActionButton theme={theme} label={actionLabel} size="sm" onPress={onAction} />
      ) : null}
    </View>
  );
}

export function EmptyState({
  theme,
  icon = "Inbox",
  title,
  description,
  actionLabel,
  onAction,
}: {
  theme: Theme;
  icon?: string;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const fs = fontSizes(theme);
  return (
    <View
      style={{
        paddingVertical: 48,
        paddingHorizontal: 24,
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
      }}
    >
      <Icon name={icon} size={28} color={theme.colors.foregroundMuted} />
      <Text style={{ color: theme.colors.foreground, fontSize: fs.lg, fontWeight: "600" }}>
        {title}
      </Text>
      <Text
        style={{
          color: theme.colors.foregroundMuted,
          fontSize: fs.sm,
          textAlign: "center",
          maxWidth: 360,
        }}
      >
        {description}
      </Text>
      {actionLabel && onAction ? (
        <ActionButton
          theme={theme}
          label={actionLabel}
          variant="primary"
          onPress={onAction}
          style={{ marginTop: 6 }}
        />
      ) : null}
    </View>
  );
}

export function SkeletonList({ theme, rows = 8 }: { theme: Theme; rows?: number }) {
  return (
    <View style={{ gap: 8, paddingVertical: 8 }}>
      {Array.from({ length: rows }, (_, idx) => (
        <View
          key={idx}
          style={{
            height: 54,
            borderRadius: 8,
            backgroundColor: theme.colors.surface1,
            borderWidth: 1,
            borderColor: theme.colors.border,
            paddingHorizontal: 12,
            justifyContent: "center",
            gap: 8,
          }}
        >
          <View
            style={{
              height: 12,
              width: idx % 2 === 0 ? "58%" : "44%",
              borderRadius: 4,
              backgroundColor: theme.colors.surface2,
            }}
          />
          <View
            style={{
              height: 9,
              width: idx % 3 === 0 ? "32%" : "24%",
              borderRadius: 4,
              backgroundColor: theme.colors.surface2,
            }}
          />
        </View>
      ))}
    </View>
  );
}

export function shortenPath(path: string): string {
  return path
    .replace(/^\/Users\/[^/]+(?=\/|$)/, "~")
    .replace(/^\/home\/[^/]+(?=\/|$)/, "~")
    .replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/, "~");
}

export interface PickerOption {
  value: string;
  label: string;
  hint?: string;
  dotColor?: string;
  icon?: string;
  badge?: string;
}

const MAX_PICKER_ROWS = 80;

export function SearchablePickerModal({
  theme,
  title,
  open,
  onOpenChange,
  options,
  selected,
  many = false,
  placeholder = "搜索…",
  confirmLabel = "应用",
  emptyText = "没有匹配的项目",
  itemIcon,
  modalIcon,
  onConfirm,
}: {
  theme: Theme;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: PickerOption[];
  selected: string[];
  many?: boolean;
  placeholder?: string;
  confirmLabel?: string;
  emptyText?: string;
  itemIcon?: string;
  modalIcon?: string;
  onConfirm: (values: string[]) => void;
}) {
  const fs = fontSizes(theme);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<string[]>(selected);

  // Sync draft when modal re-opens with new selection
  const selectedKey = selected.join("\u0000");
  const [lastOpenKey, setLastOpenKey] = useState("");
  const currentOpenKey = open ? `1:${selectedKey}` : "0";
  if (currentOpenKey !== lastOpenKey) {
    setLastOpenKey(currentOpenKey);
    if (open) {
      setDraft(selected);
      setQuery("");
    }
  }

  const filtered = useMemo(() => {
    const words = query.trim().toLowerCase();
    if (!words) return options;
    return options.filter((opt) =>
      `${opt.label} ${opt.hint ?? ""} ${opt.badge ?? ""}`.toLowerCase().includes(words),
    );
  }, [options, query]);

  const visible = filtered.slice(0, MAX_PICKER_ROWS);
  const hiddenCount = filtered.length - visible.length;
  const draftSet = useMemo(() => new Set(draft), [draft]);

  const toggle = (value: string) => {
    if (!many) {
      onConfirm([value]);
      onOpenChange(false);
      return;
    }
    setDraft((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
  };

  return (
    <Modal
      title={title}
      icon={
        modalIcon ? (
          <Icon name={modalIcon} size={16} color={theme.colors.foregroundMuted} />
        ) : undefined
      }
      open={open}
      onOpenChange={onOpenChange}
    >
      <Modal.Content
        style={{ backgroundColor: theme.colors.surface1 }}
        contentContainerStyle={{ padding: 12, gap: 10 }}
      >
        {/* Inset rounded search box */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            minHeight: 36,
            paddingHorizontal: 10,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface2,
          }}
        >
          <Icon name="Search" size={14} color={theme.colors.foregroundMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={placeholder}
            placeholderTextColor={theme.colors.foregroundMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={{
              flex: 1,
              color: theme.colors.foreground,
              fontSize: fs.base,
              paddingVertical: 6,
            }}
          />
          {query ? (
            <ActionButton
              theme={theme}
              icon="X"
              variant="ghost"
              size="sm"
              accessibilityLabel="清除搜索"
              onPress={() => setQuery("")}
            />
          ) : null}
        </View>

        {/* Rounded divider-less rows */}
        {visible.length === 0 ? (
          <View style={{ paddingVertical: 28, alignItems: "center", gap: 6 }}>
            <Icon name="Inbox" size={20} color={theme.colors.foregroundMuted} />
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
              {emptyText}
            </Text>
          </View>
        ) : (
          <View style={{ gap: 2 }}>
            {visible.map((item) => {
              const isSelected = draftSet.has(item.value);
              const dotHex =
                item.dotColor && /^#?[0-9a-f]{6}$/i.test(item.dotColor)
                  ? `#${item.dotColor.replace(/^#/, "")}`
                  : null;
              const rowIcon = item.icon ?? itemIcon;
              return (
                <Pressable
                  key={item.value || "__all__"}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => toggle(item.value)}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 9,
                    borderRadius: 8,
                    backgroundColor:
                      pressed || isSelected ? theme.colors.surface2 : "transparent",
                  })}
                >
                  {dotHex ? (
                    <View
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 5,
                        backgroundColor: dotHex,
                      }}
                    />
                  ) : rowIcon ? (
                    <Icon
                      name={rowIcon}
                      size={15}
                      color={isSelected ? theme.colors.accent : theme.colors.foregroundMuted}
                    />
                  ) : null}

                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.foreground,
                        fontSize: fs.base,
                        fontWeight: isSelected ? "600" : "500",
                      }}
                    >
                      {item.label}
                    </Text>
                    {item.hint ? (
                      <Text
                        numberOfLines={1}
                        ellipsizeMode="middle"
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: fs.sm,
                        }}
                      >
                        {item.hint}
                      </Text>
                    ) : null}
                  </View>

                  {item.badge ? (
                    <View
                      style={{
                        paddingHorizontal: 6,
                        paddingVertical: 2,
                        borderRadius: 6,
                        backgroundColor: theme.colors.surface0,
                        borderWidth: 1,
                        borderColor: theme.colors.border,
                      }}
                    >
                      <Text
                        style={{
                          color: theme.colors.foregroundMuted,
                          fontSize: fs.sm - 1,
                          fontWeight: "500",
                        }}
                      >
                        {item.badge}
                      </Text>
                    </View>
                  ) : null}

                  {isSelected ? (
                    <Icon name="Check" size={15} color={theme.colors.accent} />
                  ) : null}
                </Pressable>
              );
            })}
            {hiddenCount > 0 ? (
              <Text
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: fs.sm,
                  textAlign: "center",
                  paddingTop: 6,
                }}
              >
                还有 {hiddenCount} 项，请输入关键词缩小范围
              </Text>
            ) : null}
          </View>
        )}

        {many ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingTop: 10,
              borderTopWidth: 1,
              borderTopColor: theme.colors.border,
            }}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
              已选 {draft.length} 项
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <ActionButton
                theme={theme}
                label="取消"
                onPress={() => onOpenChange(false)}
              />
              <ActionButton
                theme={theme}
                label={confirmLabel}
                variant="primary"
                onPress={() => {
                  onConfirm(draft);
                  onOpenChange(false);
                }}
              />
            </View>
          </View>
        ) : null}
      </Modal.Content>
    </Modal>
  );
}
