import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  ScrollView,
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  useToast,
  type SettingsInputHandle,
} from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { accountRpc, giteaHostSettings } from "../shared/protocol";
import { giteaKeys, unwrapResult } from "./api";
import { fontSizes } from "./ui-parts";

export function GiteaSettingsScreen({ theme, host, layout }: PluginSurfaceProps) {
  const fs = fontSizes(theme);
  const toast = useToast();
  const queryClient = useQueryClient();
  const fetchAccount = useRpc(accountRpc);
  const hostSettings = useSettings(giteaHostSettings);

  const repoRef = useRef<SettingsInputHandle>(null);
  const [repoDraft, setRepoDraft] = useState<string | null>(null);

  const accountQuery = useQuery({
    queryKey: giteaKeys.account(host.id),
    queryFn: async () => unwrapResult(await fetchAccount({})),
  });

  const status = accountQuery.data;
  const active = status?.active ?? null;
  const logins = status?.logins ?? [];

  const handleSelectLogin = async (nextName: string) => {
    if (hostSettings.status !== "ready") return;
    const ok = await hostSettings.save(
      { ...hostSettings.values, selectedLogin: nextName },
      hostSettings.revision,
    );
    if (ok) {
      await queryClient.invalidateQueries({ queryKey: ["gitea", host.id] });
      toast.show("已切换 Gitea 登录", { variant: "success" });
    } else {
      toast.error(hostSettings.saveError ?? "切换失败");
    }
  };

  const saveDefaultRepo = async () => {
    if (hostSettings.status !== "ready") return;
    const nextRepo = (
      repoRef.current?.getText() ??
      repoDraft ??
      hostSettings.values.defaultRepo
    ).trim();
    const ok = await hostSettings.save(
      { ...hostSettings.values, defaultRepo: nextRepo },
      hostSettings.revision,
    );
    if (ok) {
      setRepoDraft(null);
      toast.show("已保存默认仓库", { variant: "success" });
    } else {
      toast.error(hostSettings.saveError ?? "保存失败");
    }
  };

  const recheck = async () => {
    await queryClient.invalidateQueries({ queryKey: ["gitea", host.id] });
    toast.show("已重新检测 Gitea 登录", { variant: "info" });
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{
        padding: layout.compact ? 16 : 24,
        gap: 20,
        maxWidth: 720,
        width: "100%",
      }}
      keyboardShouldPersistTaps="handled"
    >
      <SettingsSection title="Gitea 自动识别账号">
        <SettingsCard>
          {accountQuery.isLoading ? (
            <SettingsRow label="检测状态" hint="正在读取宿主机 tea CLI 与环境变量…" />
          ) : active ? (
            <>
              <SettingsRow
                label="当前账号"
                hint={`${active.login} @ ${active.url}（宿主机：${host.label}，来源：${
                  active.source === "tea" ? "tea CLI" : "环境变量"
                }）`}
              >
                <Text style={{ color: theme.colors.statusSuccess, fontSize: fs.sm, fontWeight: "500" }}>
                  已识别
                </Text>
              </SettingsRow>
              {logins.length > 1 && hostSettings.status === "ready" ? (
                <SettingsSelect
                  label="切换登录"
                  hint="检测到多个 Gitea 登录配置，选择默认使用的一项。"
                  value={active.name}
                  options={logins.map((entry) => ({
                    value: entry.name,
                    label: `${entry.login || entry.name} @ ${entry.url}`,
                  }))}
                  disabled={hostSettings.saving}
                  onValueChange={(value) => void handleSelectLogin(value)}
                />
              ) : null}
            </>
          ) : (
            <SettingsRow
              label="未检测到登录"
              hint={`请在本机（${host.label}）运行 tea login add，或设置 GITEA_URL 与 GITEA_TOKEN 环境变量。`}
            >
              <Text style={{ color: theme.colors.statusWarning, fontSize: fs.sm, fontWeight: "500" }}>
                未配置
              </Text>
            </SettingsRow>
          )}
          <SettingsAction
            label="重新检测"
            hint="重新扫描 tea CLI 配置文件和环境变量。"
            actionLabel={accountQuery.isFetching ? "检测中…" : "检测"}
            disabled={accountQuery.isFetching}
            onPress={() => void recheck()}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="宿主机默认配置">
        <SettingsCard>
          {hostSettings.status === "loading" ? (
            <SettingsRow label="默认仓库" hint="正在加载设置…" />
          ) : hostSettings.status === "ready" ? (
            <>
              <SettingsInput
                ref={repoRef}
                label="默认仓库（owner/repo）"
                hint="用于聊天附件搜索的默认仓库；留空则搜索全部有权限的仓库。"
                initialValue={hostSettings.values.defaultRepo}
                placeholder="例如 org/project"
                onChangeText={setRepoDraft}
                error={hostSettings.saveError}
              />
              <SettingsAction
                label="保存默认仓库"
                actionLabel={hostSettings.saving ? "保存中…" : "保存"}
                disabled={hostSettings.saving}
                onPress={() => void saveDefaultRepo()}
              />
            </>
          ) : (
            <SettingsRow label="默认仓库" error={hostSettings.error}>
              <View />
            </SettingsRow>
          )}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="凭据与安全说明">
        <SettingsCard>
          <SettingsRow
            label="自动读取（只读）"
            hint="仅从宿主机 tea CLI 配置（如 ~/Library/Application Support/tea/config.yml）或 GITEA_TOKEN_<HOST> / GITEA_URL + GITEA_TOKEN 环境变量读取，不另行保存 Token，也不会将 Token 传回前端或写入日志。"
          />
          <SettingsRow
            label="TLS 校验"
            hint="保持严格 HTTPS 证书验证，额外信任操作系统证书库（用于私有 CA），且永不跟随重定向。"
          />
        </SettingsCard>
      </SettingsSection>
    </ScrollView>
  );
}
