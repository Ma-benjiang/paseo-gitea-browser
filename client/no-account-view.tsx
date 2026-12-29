import type { PluginHostProps } from "@getpaseo/plugin/client";
import { copyText, Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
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
          maxWidth: 500,
          backgroundColor: theme.colors.surface1,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: theme.colors.border,
          padding: layout.compact ? 18 : 24,
          gap: 14,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Icon icon={GITEA_ICON} size={24} />
          <Text style={{ color: theme.colors.foreground, fontSize: fs.xl, fontWeight: "700" }}>
            未检测到 Gitea 登录
          </Text>
        </View>

        <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, lineHeight: fs.sm * 1.55 }}>
          本插件会自动复用宿主机（{host.label}）上已有的 tea CLI 登录配置或环境变量，无需在这里手动填写网址和 Token。
        </Text>

        <View
          style={{
            backgroundColor: theme.colors.surface2,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: theme.colors.border,
            padding: 12,
            gap: 8,
          }}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: fs.sm, fontWeight: "600" }}>
            方式一：使用 tea CLI 登录（推荐）
          </Text>
          <Text
            selectable
            style={{
              color: theme.colors.foreground,
              fontSize: fs.code,
              fontFamily: "monospace",
            }}
          >
            {TEA_LOGIN_CMD}
          </Text>
          <View style={{ flexDirection: "row" }}>
            <ActionButton
              theme={theme}
              icon="Copy"
              label="复制命令"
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
        </View>

        <View
          style={{
            backgroundColor: theme.colors.surface2,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: theme.colors.border,
            padding: 12,
            gap: 4,
          }}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: fs.sm, fontWeight: "600" }}>
            方式二：环境变量
          </Text>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, lineHeight: fs.sm * 1.5 }}>
            设置 GITEA_TOKEN_&lt;HOST&gt;（配合 tea 登录条目覆盖），或同时设置 GITEA_URL（https://）与 GITEA_TOKEN。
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
                  fontSize: fs.code - 1,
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
