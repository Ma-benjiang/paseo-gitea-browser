import type { PluginHostProps } from "@getpaseo/plugin/client";
import { copyText, Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { hairline, RADIUS, softToneColors } from "./design";
import { GITEA_ICON } from "./icons";
import { ActionButton, ErrorBanner, fontSizes } from "./ui-parts";

const TEA_LOGIN_CMD =
  "tea login add --name gitea --url https://git.example.com --token <YOUR_TOKEN>";

export function NoAccountView({
  theme,
  host,
  layout,
  checkedPaths,
  initialError,
  refreshing = false,
  onRefresh,
}: PluginHostProps & {
  checkedPaths: string[];
  initialError?: string | null;
  refreshing?: boolean;
  onRefresh: () => void;
}) {
  const fs = fontSizes(theme);
  const toast = useToast();
  const accentColors = softToneColors(theme, "accent");

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        alignItems: "center",
        padding: layout.compact ? 16 : 24,
      }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: 480,
          backgroundColor: theme.colors.surface1,
          borderRadius: RADIUS.lg + 2,
          borderWidth: 1,
          borderColor: hairline(theme),
          padding: layout.compact ? 20 : 26,
          gap: 16,
        }}
      >
        <View style={{ alignItems: "flex-start", gap: 12 }}>
          <View
            style={{
              width: 46,
              height: 46,
              borderRadius: 13,
              backgroundColor: accentColors.bg,
              borderWidth: 1,
              borderColor: accentColors.border,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon icon={GITEA_ICON} size={24} />
          </View>
          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.foreground, fontSize: fs.xl, fontWeight: "500" }}>
              未检测到 Gitea 登录
            </Text>
            <Text
              style={{
                color: theme.colors.foregroundMuted,
                fontSize: fs.sm,
                lineHeight: fs.sm * 1.55,
              }}
            >
              插件会自动复用宿主机（{host.label}）上已有的 tea CLI 登录配置或环境变量，无需在这里手动填写网址与 Token。
            </Text>
          </View>
        </View>

        <View
          style={{
            backgroundColor: theme.colors.surface2,
            borderRadius: RADIUS.md,
            borderWidth: 1,
            borderColor: hairline(theme),
            padding: 12,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ color: theme.colors.foreground, fontSize: fs.sm, fontWeight: "500" }}>
              方式一：tea CLI 登录（推荐）
            </Text>
            <ActionButton
              theme={theme}
              icon="Copy"
              label="复制"
              variant="ghost"
              size="sm"
              onPress={async () => {
                try {
                  await copyText(TEA_LOGIN_CMD);
                  toast.show("已复制命令", { variant: "success" });
                } catch {
                  toast.error("无法复制，请手动选中命令。");
                }
              }}
            />
          </View>
          <View
            style={{
              backgroundColor: theme.colors.surface0,
              borderRadius: RADIUS.xs,
              borderWidth: 1,
              borderColor: hairline(theme),
              padding: 10,
            }}
          >
            <Text
              selectable
              style={{
                color: theme.colors.foreground,
                fontSize: fs.code - 0.5,
                fontFamily: "monospace",
                lineHeight: fs.code * 1.45,
              }}
            >
              {TEA_LOGIN_CMD}
            </Text>
          </View>
        </View>

        <View
          style={{
            backgroundColor: theme.colors.surface2,
            borderRadius: RADIUS.md,
            borderWidth: 1,
            borderColor: hairline(theme),
            padding: 12,
            gap: 4,
          }}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: fs.sm, fontWeight: "500" }}>
            方式二：环境变量
          </Text>
          <Text
            style={{
              color: theme.colors.foregroundMuted,
              fontSize: fs.sm - 0.5,
              lineHeight: fs.sm * 1.5,
            }}
          >
            设置 GITEA_TOKEN_&lt;HOST&gt;（覆盖 tea 登录条目），或同时设置 GITEA_URL（https://）与 GITEA_TOKEN。
          </Text>
        </View>

        {checkedPaths.length > 0 ? (
          <View style={{ gap: 2 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm - 1 }}>
              已检查的配置路径：
            </Text>
            {checkedPaths.map((path) => (
              <Text
                key={path}
                selectable
                style={{
                  color: theme.colors.foregroundMuted,
                  fontSize: fs.code - 1.5,
                  fontFamily: "monospace",
                }}
              >
                {path}
              </Text>
            ))}
          </View>
        ) : null}

        {initialError ? <ErrorBanner theme={theme} message={initialError} /> : null}

        <ActionButton
          theme={theme}
          label={refreshing ? "检测中…" : "重新检测"}
          icon="RefreshCw"
          variant="primary"
          loading={refreshing}
          onPress={onRefresh}
        />
      </View>
    </ScrollView>
  );
}
