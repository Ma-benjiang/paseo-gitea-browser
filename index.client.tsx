import {
  useWorkspace,
  type PluginClientContext,
  type PluginScreenProps,
  type PluginSidebarItemProps,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { GiteaApp } from "./client/gitea-app";
import { GITEA_ICON } from "./client/icons";
import {
  GiteaComposerPill,
  GiteaWorkspaceBadge,
} from "./client/paseo-native";
import { GiteaSettingsScreen } from "./client/settings";
import { giteaDarkTheme, giteaLightTheme } from "./client/themes";
import { parseTargetRef } from "./shared/helpers";
import { giteaAttachmentSource } from "./shared/protocol";

function GiteaScreen(props: PluginScreenProps) {
  return (
    <GiteaApp
      theme={props.theme}
      host={props.host}
      layout={props.layout}
      navigation={props.navigation}
      params={props.params}
    />
  );
}

function GiteaWorkspacePanel(props: PluginWorkspacePanelProps) {
  const directory = useWorkspace(props.workspaceId, (workspace) => workspace.directory);
  const branch = useWorkspace(props.workspaceId, (workspace) => workspace.branch);
  const wsName = useWorkspace(props.workspaceId, (workspace) => workspace.title || workspace.name);
  return (
    <GiteaApp
      theme={props.theme}
      host={props.host}
      layout={props.layout}
      navigation={props.navigation}
      workspaceId={props.workspaceId}
      workspaceCwd={directory}
      workspaceBranch={branch}
      workspaceName={wsName}
    />
  );
}

function GiteaSidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon={GITEA_ICON}
      label="Gitea"
      active={currentScreen?.screenId === "main"}
      onPress={() => openScreen({ screenId: "main" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  const cleanups: (() => void | Promise<void>)[] = [];

  cleanups.push(
    client.addScreen({
      id: "main",
      title: "Gitea",
      Component: GiteaScreen,
    }),
  );

  cleanups.push(
    client.addSidebarHeaderItem({
      id: "gitea",
      title: "Gitea",
      Component: GiteaSidebarItem,
    }),
  );

  cleanups.push(
    client.addWorkspacePanel({
      id: "gitea",
      title: "Gitea",
      icon: GITEA_ICON,
      locations: ["explorer"],
      minWidth: 360,
      Component: GiteaWorkspacePanel,
    }),
  );

  cleanups.push(
    client.addSettingsScreen({
      id: "connection",
      title: "Gitea",
      icon: GITEA_ICON,
      Component: GiteaSettingsScreen,
    }),
  );

  cleanups.push(
    client.addAction({
      id: "open",
      title: "打开 Gitea 任务",
      icon: GITEA_ICON,
      context: "global",
      run: ({ openScreen }) => openScreen({ screenId: "main" }),
    }),
  );

  cleanups.push(
    client.addAction({
      id: "search.focus",
      title: "聚焦 Gitea 搜索框",
      icon: "Search",
      context: "global",
    }),
  );

  cleanups.push(
    client.addAction({
      id: "edit.save",
      title: "保存 PR / Issue 编辑",
      icon: "Check",
      context: "global",
    }),
  );

  cleanups.push(
    client.addAction({
      id: "edit.cancel",
      title: "取消 PR / Issue 编辑",
      icon: "X",
      context: "global",
    }),
  );

  cleanups.push(
    client.addKeybinding({
      action: "open",
      combo: "Mod+Alt+G",
    }),
  );

  cleanups.push(
    client.addKeybinding({
      action: "search.focus",
      combo: "Mod+F",
      when: { scope: "gitea-list" },
    }),
  );

  cleanups.push(
    client.addKeybinding({
      action: "edit.save",
      combo: "Mod+Enter",
      when: { scope: "gitea-detail-edit" },
    }),
  );

  cleanups.push(
    client.addKeybinding({
      action: "edit.cancel",
      combo: "Escape",
      when: { scope: "gitea-detail-edit" },
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-gitea",
      action: "open",
      keywords: ["gitea", "pr", "issue", "pull request", "board"],
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-gitea-panel",
      title: "在当前工作区打开 Gitea 面板",
      icon: GITEA_ICON,
      context: "workspace",
      keywords: ["gitea", "panel", "explorer"],
      onSelect: ({ workspaceLayout }) => {
        workspaceLayout.open({ panelId: "gitea" });
      },
    }),
  );

  cleanups.push(client.addTheme(giteaLightTheme));
  cleanups.push(client.addTheme(giteaDarkTheme));

  cleanups.push(client.addAttachmentSource(giteaAttachmentSource));

  cleanups.push(
    client.addWorkspaceRowBadgeItem({
      id: "gitea-link",
      title: "Gitea PR / Issue",
      icon: GITEA_ICON,
      Component: GiteaWorkspaceBadge,
    }),
  );

  cleanups.push(
    client.addComposerPillItem({
      id: "gitea-link",
      title: "Gitea PR / Issue",
      Component: GiteaComposerPill,
    }),
  );

  cleanups.push(
    client.addSlashCommand({
      name: "gitea",
      description: "打开 Gitea 任务或指定 PR / Issue",
      argumentHint: "[搜索词 或 owner/repo#编号]",
      context: "workspace",
      onSubmit: ({ args, openScreen }) => {
        const trimmed = args.trim();
        if (!trimmed) {
          openScreen({ screenId: "main" });
          return;
        }
        const ref = parseTargetRef(trimmed);
        if (ref) {
          openScreen({
            screenId: "main",
            params: { repo: ref.repo, kind: "pulls", number: String(ref.number) },
          });
          return;
        }
        openScreen({
          screenId: "main",
          params: { q: trimmed },
        });
      },
    }),
  );

  return () => {
    for (const stop of cleanups.reverse()) {
      void stop();
    }
  };
}
