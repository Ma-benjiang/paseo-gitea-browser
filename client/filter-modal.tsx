import { useRpc, type PluginHostProps } from "@getpaseo/plugin/client";
import { Modal, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { repoFactsRpc, type Filters, type Kind } from "../shared/protocol";
import { blank, formatQuery, parseQuery } from "../shared/query";
import { giteaKeys, unwrapResult } from "./api";
import { hairline, hoverFill, isHovered, pressedFill, RADIUS, softToneColors } from "./design";
import { ActionButton, fontSizes } from "./ui-parts";

const STATES: [Filters["state"], string][] = [
  ["open", "Open"],
  ["closed", "Closed"],
  ["merged", "Merged"],
  ["all", "全部"],
];

export function FilterModal({
  theme,
  host,
  open,
  onOpenChange,
  kind,
  repo,
  query,
  onApply,
}: {
  theme: PluginHostProps["theme"];
  host: PluginHostProps["host"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: Kind;
  repo: string | null;
  query: string;
  onApply: (nextQuery: string) => void;
}) {
  const fs = fontSizes(theme);
  const fetchRepoFacts = useRpc(repoFactsRpc);
  const [labelInput, setLabelInput] = useState("");
  const filters = parseQuery(query, kind);
  const accentColors = softToneColors(theme, "accent");

  const factsQuery = useQuery({
    queryKey: giteaKeys.repoFacts(host.id, repo ?? ""),
    queryFn: async () => unwrapResult(await fetchRepoFacts({ repo: repo! })),
    enabled: open && Boolean(repo),
    staleTime: 5 * 60 * 1000,
  });

  const patch = (next: Partial<Filters>) => {
    onApply(formatQuery({ ...filters, ...next }));
  };

  const chip = (label: string, active: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={(state) => ({
        paddingHorizontal: 11,
        paddingVertical: 5.5,
        borderRadius: RADIUS.pill,
        borderWidth: 0,
        backgroundColor: active
          ? accentColors.bg
          : state.pressed
            ? pressedFill(theme)
            : isHovered(state)
              ? hoverFill(theme)
              : theme.colors.surface2,
      })}
    >
      <Text
        style={{
          color: active ? accentColors.fg : theme.colors.foreground,
          fontSize: fs.sm,
          fontWeight: active ? "500" : "400",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );

  const nobody = {
    author: null,
    assignee: null,
    reviewer: null,
    reviewedBy: null,
    mentions: null,
  };
  const isWho = (target: Partial<Filters>) =>
    Object.entries({ ...nobody, ...target }).every(
      ([slot, val]) => filters[slot as keyof Filters] === val,
    );

  const repoLabels = factsQuery.data?.labels.map((l) => l.name) ?? [];
  const addManualLabel = () => {
    const trimmed = labelInput.trim();
    if (!trimmed) return;
    patch({ labels: [...new Set([...filters.labels, trimmed])] });
    setLabelInput("");
  };

  return (
    <Modal title="筛选条件" open={open} onOpenChange={onOpenChange}>
      <Modal.Content style={{ backgroundColor: theme.colors.surface1 }}>
        <View style={{ gap: 8 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "500" }}>
            状态
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {STATES.filter(([state]) => kind === "pulls" || state !== "merged").map(
              ([state, text]) => chip(text, filters.state === state, () => patch({ state })),
            )}
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "500" }}>
            快速筛选
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {chip("所有人", isWho({}), () => patch(nobody))}
            {chip("我创建的", isWho({ author: "@me" }), () =>
              patch({ ...nobody, author: "@me" }),
            )}
            {chip("Assign 给我", isWho({ assignee: "@me" }), () =>
              patch({ ...nobody, assignee: "@me" }),
            )}
            {chip("提到我", isWho({ mentions: "@me" }), () =>
              patch({ ...nobody, mentions: "@me" }),
            )}
            {kind === "pulls"
              ? chip("等我 Review", isWho({ reviewer: "@me" }), () =>
                  patch({ ...nobody, reviewer: "@me" }),
                )
              : null}
            {kind === "pulls"
              ? chip("我 Review 过", isWho({ reviewedBy: "@me" }), () =>
                  patch({ ...nobody, reviewedBy: "@me" }),
                )
              : null}
          </View>
        </View>

        {kind === "pulls" ? (
          <View style={{ gap: 8 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "500" }}>
              Draft
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {chip("全部", filters.draft === null, () => patch({ draft: null }))}
              {chip("只看 Draft", filters.draft === true, () => patch({ draft: true }))}
              {chip("不含 Draft", filters.draft === false, () => patch({ draft: false }))}
            </View>
          </View>
        ) : null}

        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "500" }}>
              Author
            </Text>
            <TextInput
              value={filters.author ?? ""}
              onChangeText={(value) => patch({ author: value.trim() || null })}
              placeholder="用户名或 @me"
              placeholderTextColor={theme.colors.foregroundMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={{
                backgroundColor: theme.colors.surface2,
                color: theme.colors.foreground,
                borderColor: hairline(theme),
                borderWidth: 1,
                borderRadius: RADIUS.sm,
                paddingHorizontal: 10,
                paddingVertical: 8,
                fontSize: fs.base,
              }}
            />
          </View>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "500" }}>
              Assignee
            </Text>
            <TextInput
              value={filters.assignee ?? ""}
              onChangeText={(value) => patch({ assignee: value.trim() || null })}
              placeholder="用户名或 @me"
              placeholderTextColor={theme.colors.foregroundMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={{
                backgroundColor: theme.colors.surface2,
                color: theme.colors.foreground,
                borderColor: hairline(theme),
                borderWidth: 1,
                borderRadius: RADIUS.sm,
                paddingHorizontal: 10,
                paddingVertical: 8,
                fontSize: fs.base,
              }}
            />
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: fs.sm, fontWeight: "500" }}>
            Labels
          </Text>
          {repoLabels.length > 0 ? (
            <ScrollView horizontal style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6 }}>
              {repoLabels.map((name) => {
                const active = filters.labels.includes(name);
                return chip(name, active, () =>
                  patch({
                    labels: active
                      ? filters.labels.filter((other) => other !== name)
                      : [...filters.labels, name],
                  }),
                );
              })}
            </ScrollView>
          ) : (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput
                value={labelInput}
                onChangeText={setLabelInput}
                placeholder="输入 Label 名称"
                placeholderTextColor={theme.colors.foregroundMuted}
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={addManualLabel}
                style={{
                  flex: 1,
                  backgroundColor: theme.colors.surface2,
                  color: theme.colors.foreground,
                  borderColor: hairline(theme),
                  borderWidth: 1,
                  borderRadius: RADIUS.sm,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  fontSize: fs.base,
                }}
              />
              <ActionButton theme={theme} label="添加" onPress={addManualLabel} />
            </View>
          )}
          {filters.labels.length > 0 && repoLabels.length === 0 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {filters.labels.map((name) =>
                chip(`${name} ×`, true, () =>
                  patch({ labels: filters.labels.filter((other) => other !== name) }),
                ),
              )}
            </View>
          ) : null}
        </View>

        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            paddingTop: 10,
            borderTopWidth: 1,
            borderTopColor: hairline(theme),
          }}
        >
          <ActionButton
            theme={theme}
            label="清除全部"
            variant="ghost"
            onPress={() => onApply(formatQuery({ ...blank(kind), state: "open" }))}
          />
          <ActionButton
            theme={theme}
            label="完成"
            variant="primary"
            onPress={() => onOpenChange(false)}
          />
        </View>
      </Modal.Content>
    </Modal>
  );
}
