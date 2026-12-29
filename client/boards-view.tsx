import { useRpc, type PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { Pressable, Text, View } from "react-native";
import { toneOf } from "../shared/helpers";
import { boardRpc, boardsRpc, type Board, type Task } from "../shared/protocol";
import { errorText, giteaKeys, unwrapResult } from "./api";
import { hairline, hoverFill, isHovered, pressedFill, RADIUS } from "./design";
import {
  AvatarStack,
  EmptyState,
  ErrorBanner,
  fontSizes,
  LabelDot,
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
  onStartTask,
}: {
  theme: PluginHostProps["theme"];
  host: PluginHostProps["host"];
  repo: string | null;
  selectedBoardId: number | null;
  onSelectBoard: (id: number) => void;
  onOpenTask: (task: Task) => void;
  onStartTask?: (task: Task) => void;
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
  const chosen: Board | undefined = boards.find((b) => b.id === selectedBoardId) ?? boards[0];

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
        title="请先选择仓库"
        description="Gitea 的看板属于单个仓库，请在上方选择一个仓库。"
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
        title="没有看板"
        description="这个仓库目前没有 Open 状态的 Project 看板。"
      />
    );
  }

  return (
    <View style={{ flex: 1, gap: 12 }}>
      <ScrollView horizontal style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 4 }}>
        {boards.map((board) => {
          const active = board.id === chosen?.id;
          return (
            <Pressable
              key={board.id}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onSelectBoard(board.id)}
              style={(state) => ({
                paddingHorizontal: 11,
                paddingVertical: 5,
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
              <Text
                style={{
                  color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                  fontSize: fs.sm,
                  fontWeight: active ? "500" : "400",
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
        <ScrollView
          horizontal
          style={{ flex: 1 }}
          contentContainerStyle={{ gap: 12, paddingBottom: 12 }}
        >
          {(columnsQuery.data ?? []).map((column) => {
            const rawColor = column.color.replace(/^#/, "");
            const dotColor = /^[0-9a-f]{6}$/i.test(rawColor) ? `#${rawColor}` : null;
            return (
              <View
                key={column.id}
                style={{
                  width: 280,
                  borderRadius: RADIUS.lg,
                  borderWidth: 1,
                  borderColor: hairline(theme),
                  backgroundColor: theme.colors.surface1,
                  overflow: "hidden",
                  maxHeight: "100%",
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    borderBottomWidth: 1,
                    borderBottomColor: hairline(theme),
                  }}
                >
                  {dotColor ? (
                    <View
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 3.5,
                        backgroundColor: dotColor,
                      }}
                    />
                  ) : null}
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      color: theme.colors.foreground,
                      fontSize: fs.sm,
                      fontWeight: "500",
                    }}
                  >
                    {column.title}
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.foregroundMuted,
                      fontSize: fs.sm - 1,
                      fontWeight: "400",
                    }}
                  >
                    {column.items.length}
                  </Text>
                </View>

                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 8, gap: 6 }}>
                  {column.items.map((task) => {
                    const tone = toneOf(task);
                    const color = stateToneColor(theme, tone);
                    return (
                      <Pressable
                        key={`${task.repo}#${task.number}`}
                        accessibilityRole="button"
                        onPress={() => onOpenTask(task)}
                        style={(state) => ({
                          borderRadius: RADIUS.sm,
                          borderWidth: 1,
                          borderColor: hairline(theme),
                          backgroundColor: state.pressed
                            ? pressedFill(theme)
                            : isHovered(state)
                              ? theme.colors.surface2
                              : theme.colors.surface0,
                          padding: 10,
                          gap: 8,
                        })}
                      >
                        {(state) => (
                          <>
                            <Text
                              numberOfLines={3}
                              style={{
                                color: theme.colors.foreground,
                                fontSize: fs.sm,
                                fontWeight: "400",
                                lineHeight: fs.sm * 1.4,
                              }}
                            >
                              {task.title}
                            </Text>
                            <View
                              style={{
                                flexDirection: "row",
                                flexWrap: "wrap",
                                alignItems: "center",
                                gap: 6,
                              }}
                            >
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                                <Icon name={stateIconName(task)} size={12} color={color} />
                                <Text
                                  style={{
                                    color: theme.colors.foregroundMuted,
                                    fontSize: fs.sm - 1,
                                    fontFamily: "monospace",
                                  }}
                                >
                                  #{task.number}
                                </Text>
                              </View>
                              {task.labels.slice(0, 2).map((label) => (
                                <LabelDot key={label.name} theme={theme} label={label} />
                              ))}
                              <View style={{ flex: 1 }} />
                              <AvatarStack
                                theme={theme}
                                hostId={host.id}
                                users={task.assignees.slice(0, 2)}
                                size={16}
                              />
                              {onStartTask && isHovered(state) ? (
                                <Pressable
                                  accessibilityRole="button"
                                  accessibilityLabel="交给 Agent 处理"
                                  onPress={(e) => {
                                    e.stopPropagation();
                                    onStartTask(task);
                                  }}
                                  hitSlop={4}
                                  style={(btnState) => ({
                                    width: 22,
                                    height: 22,
                                    borderRadius: 6,
                                    alignItems: "center",
                                    justifyContent: "center",
                                    backgroundColor: btnState.pressed
                                      ? pressedFill(theme)
                                      : isHovered(btnState)
                                        ? hoverFill(theme)
                                        : "transparent",
                                  })}
                                >
                                  <Icon
                                    name="Sparkles"
                                    size={12}
                                    color={theme.colors.foregroundMuted}
                                  />
                                </Pressable>
                              ) : null}
                            </View>
                          </>
                        )}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}
