import { useRpc, type PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { Pressable, Text, View } from "react-native";
import { toneOf } from "../shared/helpers";
import { boardRpc, boardsRpc, type Board, type Task } from "../shared/protocol";
import { errorText, giteaKeys, unwrapResult } from "./api";
import {
  AvatarStack,
  EmptyState,
  ErrorBanner,
  fontSizes,
  LabelChip,
  SkeletonList,
  stateIconName,
  stateToneColor,
} from "./ui-parts";

export function BoardsView({
  theme,
  host,
  repo,
  selectedBoardId,
  onSelectBoard,
  onOpenTask,
}: {
  theme: PluginHostProps["theme"];
  host: PluginHostProps["host"];
  repo: string | null;
  selectedBoardId: number | null;
  onSelectBoard: (id: number) => void;
  onOpenTask: (task: Task) => void;
}) {
  const fs = fontSizes(theme);
  const fetchBoards = useRpc(boardsRpc);
  const fetchBoard = useRpc(boardRpc);

  const boardsQuery = useQuery({
    queryKey: giteaKeys.boards(host.id, repo ?? ""),
    queryFn: async () => unwrapResult(await fetchBoards({ repo: repo! })),
    enabled: Boolean(repo),
  });

  const boards: Board[] = boardsQuery.data ?? [];
  const chosen: Board | undefined =
    boards.find((b) => b.id === selectedBoardId) ?? boards[0];

  const columnsQuery = useQuery({
    queryKey: giteaKeys.board(host.id, repo ?? "", chosen?.id ?? 0),
    queryFn: async () => unwrapResult(await fetchBoard({ repo: repo!, id: chosen!.id })),
    enabled: Boolean(repo && chosen),
  });

  if (!repo) {
    return (
      <EmptyState
        theme={theme}
        icon="FolderGit2"
        title="请先选择 repo"
        description="Gitea 的 Project 属于单个 repo。请在上方选择一个仓库。"
      />
    );
  }

  if (boardsQuery.isLoading) {
    return <SkeletonList theme={theme} rows={4} />;
  }

  if (boardsQuery.isError) {
    return (
      <ErrorBanner
        theme={theme}
        message={errorText(boardsQuery.error)}
        onRetry={() => void boardsQuery.refetch()}
      />
    );
  }

  if (boards.length === 0) {
    return (
      <EmptyState
        theme={theme}
        icon="ListChecks"
        title="没有 Project"
        description="这个 repo 没有 Open 的 Project。"
      />
    );
  }

  return (
    <View style={{ flex: 1, gap: 12 }}>
      <ScrollView horizontal style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
        {boards.map((board) => {
          const active = board.id === chosen?.id;
          return (
            <Pressable
              key={board.id}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onSelectBoard(board.id)}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: active ? theme.colors.accent : theme.colors.border,
                backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
              }}
            >
              <Text
                style={{
                  color: active ? theme.colors.accentForeground : theme.colors.foreground,
                  fontSize: fs.sm,
                  fontWeight: active ? "600" : "400",
                }}
              >
                {board.title}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {columnsQuery.isLoading ? (
        <SkeletonList theme={theme} rows={4} />
      ) : columnsQuery.isError ? (
        <ErrorBanner
          theme={theme}
          message={errorText(columnsQuery.error)}
          onRetry={() => void columnsQuery.refetch()}
        />
      ) : (
        <ScrollView horizontal style={{ flex: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 12 }}>
          {(columnsQuery.data ?? []).map((column) => (
            <View
              key={column.id}
              style={{
                width: 280,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface1,
                overflow: "hidden",
                maxHeight: "100%",
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderBottomWidth: 1,
                  borderBottomColor: theme.colors.border,
                  backgroundColor: theme.colors.surface2,
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, color: theme.colors.foreground, fontSize: fs.sm, fontWeight: "700" }}
                >
                  {column.title}
                </Text>
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm }}>
                  {column.items.length}
                </Text>
              </View>

              <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 8, gap: 8 }}>
                {column.items.map((task) => {
                  const tone = toneOf(task);
                  const color = stateToneColor(theme, tone);
                  return (
                    <Pressable
                      key={`${task.repo}#${task.number}`}
                      accessibilityRole="button"
                      onPress={() => onOpenTask(task)}
                      style={({ pressed }) => ({
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: theme.colors.border,
                        backgroundColor: theme.colors.surface0,
                        padding: 10,
                        gap: 8,
                        opacity: pressed ? 0.8 : 1,
                      })}
                    >
                      <Text
                        numberOfLines={3}
                        style={{ color: theme.colors.foreground, fontSize: fs.sm, fontWeight: "600" }}
                      >
                        {task.title}
                      </Text>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                          <Icon name={stateIconName(task)} size={12} color={color} />
                          <Text style={{ color, fontSize: fs.sm - 1, fontWeight: "600" }}>
                            #{task.number}
                          </Text>
                        </View>
                        {task.labels.slice(0, 3).map((label) => (
                          <LabelChip key={label.name} theme={theme} label={label} />
                        ))}
                        <View style={{ flex: 1 }} />
                        <AvatarStack theme={theme} hostId={host.id} users={task.assignees} size={18} />
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}
