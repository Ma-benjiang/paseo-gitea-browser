import {
  useRpc,
  useWorkspace,
  type PluginHostProps,
  type PluginSurfaceProps,
} from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  Text,
  View,
  type GestureResponderEvent,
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
import {
  borderAccent,
  hairline,
  hoverFill,
  isHovered,
  pressedFill,
  RADIUS,
  selectedFill,
  softLabelColors,
  softStateColors,
  softToneColors,
  type SemanticTone,
} from "./design";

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

export function toneColor(theme: Theme, tone: SemanticTone): string {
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
  return tone === "merged"
    ? "GitMerge"
    : tone === "draft"
      ? "GitPullRequestDraft"
      : "GitPullRequest";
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

export function shortRelativeTime(at: number, now = Date.now()): string {
  if (!Number.isFinite(at)) return "";
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return "刚刚";
  const units: [number, string][] = [
    [31_536_000, "y"],
    [2_592_000, "mo"],
    [86_400, "d"],
    [3_600, "h"],
    [60, "m"],
  ];
  const [size, suffix] = units.find(([length]) => seconds >= length) ?? [60, "m"];
  return `${Math.max(1, Math.trunc(seconds / size))}${suffix}`;
}

export const VERDICT: Record<
  Verdict,
  { text: string; icon: string; tone: "good" | "bad" | "muted" | "warn" }
> = {
  approved: { text: "已批准", icon: "CircleCheck", tone: "good" },
  changes: { text: "需修改", icon: "CircleX", tone: "bad" },
  commented: { text: "已评论", icon: "MessageSquare", tone: "muted" },
  waiting: { text: "待 Review", icon: "Clock", tone: "warn" },
};

export function reviewSummary(reviewers: Reviewer[]): {
  text: string;
  tone: "good" | "bad" | "muted" | "warn";
  icon: string;
  empty: boolean;
} {
  if (reviewers.length === 0) {
    return { text: "", tone: "muted", icon: "CircleMinus", empty: true };
  }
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
  return verdict
    ? { ...VERDICT[verdict], empty: false }
    : { text: "", tone: "muted", icon: "CircleMinus", empty: true };
}

export const CHECK: Record<
  CheckState,
  { text: string; icon: string; tone: "good" | "bad" | "warn" | "muted" }
> = {
  success: { text: "通过", icon: "CircleCheck", tone: "good" },
  failure: { text: "失败", icon: "CircleX", tone: "bad" },
  pending: { text: "运行中", icon: "Clock", tone: "warn" },
  skipped: { text: "已跳过", icon: "CircleMinus", tone: "muted" },
};

export function checkSummary(checks: Check[]): {
  text: string;
  icon: string;
  tone: "good" | "bad" | "warn" | "muted";
  empty: boolean;
} {
  const count = (state: CheckState) => checks.filter((check) => check.state === state).length;
  if (checks.length === 0) {
    return { text: "", icon: "CircleMinus", tone: "muted", empty: true };
  }
  if (count("failure")) {
    return { ...CHECK.failure, text: `${count("failure")} 失败`, empty: false };
  }
  if (count("pending")) {
    return { ...CHECK.pending, text: `${count("pending")} 运行中`, empty: false };
  }
  return { ...CHECK.success, text: `${count("success")} 通过`, empty: false };
}

export function mergeSummary(
  task: Pick<Task, "merged" | "state" | "draft">,
  facts: PullFacts,
): { text: string; tone: "good" | "warn" | "bad" | "muted" | "accent"; ready: boolean } {
  const tone = toneOf(task);
  if (tone === "merged") return { text: "已合并", tone: "accent", ready: false };
  if (tone === "closed") return { text: "已关闭", tone: "bad", ready: false };
  if (tone === "draft") return { text: "草稿", tone: "muted", ready: false };
  return facts.mergeable
    ? { text: "可合并", tone: "good", ready: true }
    : { text: "不可合并", tone: "warn", ready: false };
}

export function ActionButton({
  theme,
  label,
  icon,
  afterIcon,
  variant = "outline",
  pill = true,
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
  variant?: "primary" | "secondary" | "tinted" | "outline" | "ghost" | "danger";
  pill?: boolean;
  size?: "sm" | "md";
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  onPress: (event: GestureResponderEvent) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const fs = fontSizes(theme);
  const tinted = softToneColors(theme, "accent");
  const isIconOnly = !label;
  const height = size === "sm" ? 28 : 32;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={(state) => {
        const hovered = isHovered(state);
        const pressed = state.pressed;
        const bg =
          variant === "primary"
            ? theme.colors.accent
            : variant === "danger"
              ? theme.colors.statusDanger
              : variant === "secondary"
                ? theme.colors.surface2
                : variant === "tinted"
                  ? pressed
                    ? selectedFill(theme)
                    : tinted.bg
                  : variant === "outline"
                    ? pressed
                      ? pressedFill(theme)
                      : hovered
                        ? hoverFill(theme)
                        : "transparent"
                    : pressed
                      ? pressedFill(theme)
                      : hovered
                        ? hoverFill(theme)
                        : "transparent";
        const borderColor =
          variant === "outline" ? borderAccent(theme) : "transparent";
        return [
          {
            height,
            minHeight: height,
            width: isIconOnly ? height : undefined,
            paddingHorizontal: isIconOnly ? 0 : size === "sm" ? 10 : 14,
            borderRadius: pill ? RADIUS.pill : RADIUS.sm,
            backgroundColor: bg,
            borderWidth: variant === "outline" ? 1 : 0,
            borderColor,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            opacity: disabled ? 0.5 : pressed ? 0.82 : 1,
          },
          style,
        ];
      }}
    >
      {(state) => {
        const hovered = isHovered(state);
        const fg =
          variant === "primary"
            ? theme.colors.accentForeground
            : variant === "danger"
              ? theme.colors.surface0
              : variant === "tinted"
                ? tinted.fg
                : variant === "ghost"
                  ? hovered
                    ? theme.colors.foreground
                    : theme.colors.foregroundMuted
                  : theme.colors.foreground;
        return (
          <>
            {loading ? (
              <ActivityIndicator size="small" color={fg} />
            ) : icon ? (
              <Icon name={icon} size={size === "sm" ? 14 : 15} color={fg} />
            ) : null}
            {label ? (
              <Text
                numberOfLines={1}
                style={{
                  color: fg,
                  fontSize: size === "sm" ? fs.sm : fs.base,
                  fontWeight: "500",
                }}
              >
                {label}
              </Text>
            ) : null}
            {afterIcon && !loading ? <Icon name={afterIcon} size={12} color={fg} /> : null}
          </>
        );
      }}
    </Pressable>
  );
}

export function StatusPill({
  theme,
  icon,
  dotColor,
  label,
  tone = "muted",
  onPress,
  accessibilityLabel,
  leading,
}: {
  theme: Theme;
  icon?: string;
  dotColor?: string;
  label: string;
  tone?: SemanticTone;
  onPress?: (event: GestureResponderEvent) => void;
  accessibilityLabel?: string;
  leading?: ReactNode;
}) {
  const fs = fontSizes(theme);
  const colors = softToneColors(theme, tone);
  const inner = (
    <>
      {leading}
      {dotColor ? (
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: dotColor,
          }}
        />
      ) : icon ? (
        <Icon name={icon} size={12} color={colors.fg} />
      ) : null}
      <Text
        numberOfLines={1}
        style={{
          color: colors.fg,
          fontSize: fs.sm - 0.5,
          fontWeight: "400",
        }}
      >
        {label}
      </Text>
    </>
  );

  const hasBorder = colors.border !== "transparent";
  const baseStyle: ViewStyle = {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: RADIUS.pill,
    borderWidth: hasBorder ? 1 : 0,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    maxWidth: 220,
  };

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        onPress={onPress}
        style={(state) => [
          baseStyle,
          { opacity: state.pressed ? 0.72 : isHovered(state) ? 0.88 : 1 },
        ]}
      >
        {inner}
      </Pressable>
    );
  }

  return <View style={baseStyle}>{inner}</View>;
}

export function StateBadge({
  theme,
  task,
  compact = false,
}: {
  theme: Theme;
  task: Pick<Task, "merged" | "state" | "draft" | "url">;
  compact?: boolean;
}) {
  const fs = fontSizes(theme);
  const tone = toneOf(task);
  const colors = softStateColors(theme, tone);
  const hasBorder = colors.border !== "transparent";
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: compact ? 7 : 8,
        paddingVertical: compact ? 2 : 3,
        borderRadius: RADIUS.pill,
        backgroundColor: colors.bg,
        borderWidth: hasBorder ? 1 : 0,
        borderColor: colors.border,
      }}
    >
      <Icon name={stateIconName(task)} size={compact ? 11 : 12} color={colors.fg} />
      <Text
        style={{
          color: colors.fg,
          fontSize: fs.sm,
          fontWeight: "400",
        }}
      >
        {TONE_TEXT[tone]}
      </Text>
    </View>
  );
}

export function LabelChip({ theme, label }: { theme: Theme; label: Label }) {
  const fs = fontSizes(theme);
  const colors = softLabelColors(label.color, theme);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 7,
        paddingVertical: 1.5,
        borderRadius: RADIUS.pill,
        backgroundColor: colors.bg,
        maxWidth: 150,
      }}
    >
      <View
        style={{
          width: 6,
          height: 6,
          borderRadius: 3,
          backgroundColor: colors.dot,
        }}
      />
      <Text
        numberOfLines={1}
        style={{ color: colors.fg, fontSize: fs.sm - 0.5, fontWeight: "400" }}
      >
        {label.name}
      </Text>
    </View>
  );
}

export function LabelDot({ theme, label }: { theme: Theme; label: Label }) {
  const fs = fontSizes(theme);
  const colors = softLabelColors(label.color, theme);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        maxWidth: 96,
      }}
    >
      <View
        style={{
          width: 6,
          height: 6,
          borderRadius: 3,
          backgroundColor: colors.dot,
        }}
      />
      <Text
        numberOfLines={1}
        style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm - 1, fontWeight: "400" }}
      >
        {label.name}
      </Text>
    </View>
  );
}

export function UnderlineTabs<T extends string>({
  theme,
  options,
  value,
  onChange,
}: {
  theme: Theme;
  options: readonly { value: T; label: string; count?: number }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const fs = fontSizes(theme);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 18,
        borderBottomWidth: 1,
        borderBottomColor: hairline(theme),
      }}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(opt.value)}
            style={(state) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              paddingBottom: 9,
              paddingTop: 2,
              marginBottom: -1,
              borderBottomWidth: 2,
              borderBottomColor: active ? theme.colors.foreground : "transparent",
              opacity: state.pressed ? 0.72 : isHovered(state) ? 0.88 : 1,
            })}
          >
            <Text
              numberOfLines={1}
              style={{
                color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                fontSize: fs.sm,
                fontWeight: active ? "500" : "400",
              }}
            >
              {opt.label}
            </Text>
            {opt.count !== undefined ? (
              <Text
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: fs.sm - 1,
                  fontWeight: "400",
                }}
              >
                {opt.count}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function SegmentedControl<T extends string>({
  theme,
  options,
  value,
  onChange,
  size = "sm",
  fullWidth = false,
}: {
  theme: Theme;
  options: readonly { value: T; label: string; icon?: string; count?: number }[];
  value: T;
  onChange: (next: T) => void;
  size?: "sm" | "md";
  fullWidth?: boolean;
}) {
  const fs = fontSizes(theme);
  const height = size === "sm" ? 28 : 32;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 2,
        padding: 2,
        minHeight: height,
        borderRadius: RADIUS.pill,
        borderWidth: 1,
        borderColor: hairline(theme),
        backgroundColor: theme.colors.surface1,
        alignSelf: fullWidth ? "stretch" : "flex-start",
      }}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(opt.value)}
            style={(state) => ({
              flex: fullWidth ? 1 : undefined,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
              minHeight: height - 4,
              paddingHorizontal: size === "sm" ? 10 : 12,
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
            {opt.icon ? (
              <Icon
                name={opt.icon}
                size={size === "sm" ? 13 : 14}
                color={active ? theme.colors.foreground : theme.colors.foregroundMuted}
              />
            ) : null}
            <Text
              numberOfLines={1}
              style={{
                color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                fontSize: size === "sm" ? fs.sm : fs.base,
                fontWeight: active ? "500" : "400",
              }}
            >
              {opt.label}
            </Text>
            {opt.count !== undefined ? (
              <Text
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: fs.sm - 1,
                  fontWeight: "400",
                }}
              >
                {opt.count}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function CheckboxIndicator({
  theme,
  checked,
}: {
  theme: Theme;
  checked: boolean;
}) {
  return (
    <View
      style={{
        width: 16,
        height: 16,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: checked ? theme.colors.accent : borderAccent(theme),
        backgroundColor: checked ? theme.colors.accent : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {checked ? <Icon name="Check" size={11} color={theme.colors.accentForeground} /> : null}
    </View>
  );
}

export function RadioIndicator({
  theme,
  selected,
  color,
}: {
  theme: Theme;
  selected: boolean;
  color?: string;
}) {
  const activeColor = color ?? theme.colors.accent;
  return (
    <View
      style={{
        width: 16,
        height: 16,
        borderRadius: 8,
        borderWidth: 1.5,
        borderColor: selected ? activeColor : borderAccent(theme),
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {selected ? (
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: activeColor,
          }}
        />
      ) : null}
    </View>
  );
}

export function LiveWorkspacePill({
  theme,
  hostId,
  workspaceId,
  navigation,
  labelOverride,
  compact = false,
  subtle = false,
}: {
  theme: Theme;
  hostId: string;
  workspaceId: string;
  navigation?: PluginSurfaceProps["navigation"];
  labelOverride?: string;
  compact?: boolean;
  subtle?: boolean;
}) {
  const fs = fontSizes(theme);
  const indicator = useWorkspace(workspaceId, (w) => w.indicator);
  const wsTitle = useWorkspace(workspaceId, (w) => w.title || w.name);

  if (indicator === null && wsTitle === null) return null;

  let tone: SemanticTone = "good";
  let statusText = "打开工作区";
  let subtleText = "工作区";
  switch (indicator) {
    case "running":
      tone = "accent";
      statusText = "Agent 运行中";
      subtleText = "运行中";
      break;
    case "needs_input":
    case "attention":
      tone = "warn";
      statusText = "等待确认";
      subtleText = "待确认";
      break;
    case "waiting":
      tone = "warn";
      statusText = "等待中";
      subtleText = "等待中";
      break;
    case "failed":
      tone = "bad";
      statusText = "运行异常";
      subtleText = "异常";
      break;
    default:
      tone = "good";
      statusText = "打开工作区";
      subtleText = "工作区";
      break;
  }

  const label = labelOverride ?? (subtle ? subtleText : compact ? statusText : statusText);
  const dotColor = toneColor(theme, tone);
  const openWs = navigation
    ? (event?: GestureResponderEvent) => {
        event?.stopPropagation?.();
        navigation.openWorkspace({
          workspaceId,
          serverId: hostId,
          ...(navigation.supportsFocusHost ? { focusHost: true } : {}),
        });
      }
    : undefined;

  if (subtle) {
    return (
      <Pressable
        disabled={!openWs}
        accessibilityRole="button"
        accessibilityLabel={`${wsTitle ?? "工作区"}：${statusText}`}
        onPress={openWs}
        style={(state) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          paddingHorizontal: 5,
          paddingVertical: 1.5,
          borderRadius: RADIUS.pill,
          backgroundColor: state.pressed
            ? pressedFill(theme)
            : isHovered(state)
              ? hoverFill(theme)
              : "transparent",
        })}
      >
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: dotColor,
          }}
        />
        <Text
          numberOfLines={1}
          style={{
            color: theme.colors.foregroundMuted,
            fontSize: fs.sm - 1,
            fontWeight: "400",
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  }

  return (
    <StatusPill
      theme={theme}
      dotColor={dotColor}
      tone={tone}
      label={label}
      accessibilityLabel={`${wsTitle ?? "工作区"}：${statusText}`}
      onPress={openWs}
    />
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
        borderColor: hairline(theme),
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text
        style={{
          color: theme.colors.foregroundMuted,
          fontSize: Math.max(9, Math.floor(size * 0.52)),
          fontWeight: "500",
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
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm - 1, marginLeft: 4 }}>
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
  const colors = softToneColors(theme, "bad");
  return (
    <View
      accessibilityRole="alert"
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: RADIUS.md,
        backgroundColor: colors.bg,
      }}
    >
      <Icon name="TriangleAlert" size={16} color={colors.fg} />
      <Text style={{ flex: 1, color: colors.fg, fontSize: fs.sm, fontWeight: "400" }}>
        {message}
      </Text>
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
  const colors = softToneColors(theme, "warn");
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: RADIUS.md,
        backgroundColor: colors.bg,
      }}
    >
      <Icon name="TriangleAlert" size={16} color={colors.fg} />
      <Text style={{ flex: 1, color: colors.fg, fontSize: fs.sm, fontWeight: "400" }}>
        {message}
      </Text>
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
      <View
        style={{
          width: 44,
          height: 44,
          borderRadius: 12,
          backgroundColor: theme.colors.surface1,
          borderWidth: 1,
          borderColor: hairline(theme),
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 2,
        }}
      >
        <Icon name={icon} size={20} color={theme.colors.foregroundMuted} />
      </View>
      <Text style={{ color: theme.colors.foreground, fontSize: fs.lg, fontWeight: "500" }}>
        {title}
      </Text>
      <Text
        style={{
          color: theme.colors.foregroundMuted,
          fontSize: fs.sm,
          fontWeight: "400",
          textAlign: "center",
          maxWidth: 340,
          lineHeight: fs.sm * 1.5,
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

export function SkeletonList({ theme, rows = 7 }: { theme: Theme; rows?: number }) {
  return (
    <View style={{ gap: 6, paddingVertical: 4 }}>
      {Array.from({ length: rows }, (_, idx) => (
        <View
          key={idx}
          style={{
            borderRadius: RADIUS.sm,
            backgroundColor: theme.colors.surface1,
            paddingHorizontal: 12,
            paddingVertical: 11,
            gap: 7,
          }}
        >
          <View
            style={{
              height: 12,
              width: idx % 2 === 0 ? "68%" : "52%",
              borderRadius: 4,
              backgroundColor: theme.colors.surface2,
            }}
          />
          <View
            style={{
              height: 9,
              width: idx % 3 === 0 ? "42%" : "30%",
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
  badgeTone?: "accent" | "good" | "muted";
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
  renderLeading,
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
  renderLeading?: (item: PickerOption, selected: boolean) => ReactNode;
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
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            minHeight: 32,
            paddingHorizontal: 10,
            borderRadius: RADIUS.sm,
            borderWidth: 1,
            borderColor: hairline(theme),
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
              paddingVertical: 4,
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

        {visible.length === 0 ? (
          <View style={{ paddingVertical: 28, alignItems: "center", gap: 6 }}>
            <Icon name="Inbox" size={20} color={theme.colors.foregroundMuted} />
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "400" }}>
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
              const badgeColors = item.badge
                ? softToneColors(theme, item.badgeTone ?? "muted")
                : null;
              return (
                <Pressable
                  key={item.value || "__all__"}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => toggle(item.value)}
                  style={(state) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderRadius: RADIUS.sm,
                    backgroundColor: isSelected
                      ? selectedFill(theme)
                      : state.pressed
                        ? pressedFill(theme)
                        : isHovered(state)
                          ? hoverFill(theme)
                          : "transparent",
                  })}
                >
                  {renderLeading ? (
                    renderLeading(item, isSelected)
                  ) : dotHex ? (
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

                  <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.foreground,
                        fontSize: fs.base,
                        fontWeight: isSelected ? "500" : "400",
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
                          fontWeight: "400",
                        }}
                      >
                        {item.hint}
                      </Text>
                    ) : null}
                  </View>

                  {item.badge && badgeColors ? (
                    <View
                      style={{
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                        borderRadius: RADIUS.pill,
                        backgroundColor: badgeColors.bg,
                      }}
                    >
                      <Text
                        style={{
                          color: badgeColors.fg,
                          fontSize: fs.sm - 1,
                          fontWeight: "400",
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
                  fontWeight: "400",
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
              borderTopColor: hairline(theme),
            }}
          >
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "400" }}>
              已选 {draft.length} 项
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <ActionButton
                theme={theme}
                label="取消"
                variant="ghost"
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
