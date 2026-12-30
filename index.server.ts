import type { PluginServerContext } from "@getpaseo/plugin/server";
import { httpsTransport } from "./server/gitea.ts";
import { createServerHandlers } from "./server/handlers.ts";
import { detectBranchFromCwd, detectRepoFromCwd, discoverLogins } from "./server/tea-auth.ts";
import {
  accountRpc,
  avatarRpc,
  boardRpc,
  boardsRpc,
  commentRpc,
  createIssueRpc,
  detectRepoRpc,
  giteaHostSettings,
  mergeRpc,
  pullByBranchRpc,
  pullFactsRpc,
  repoFactsRpc,
  reposRpc,
  reviewRpc,
  searchAttachmentRpc,
  setAssigneesRpc,
  setLabelsRpc,
  setReviewersRpc,
  setStateRpc,
  taskRpc,
  tasksRpc,
  updateTaskRpc,
} from "./shared/protocol.ts";

export default function contribute(server: PluginServerContext) {
  const hostSettings = server.registerSettings(giteaHostSettings);
  const handlers = createServerHandlers({
    transport: httpsTransport,
    discover: () => discoverLogins(),
    detectRepo: detectRepoFromCwd,
    detectBranch: detectBranchFromCwd,
    readHostSettings: async () => {
      const current = await hostSettings.read();
      return current.status === "ready"
        ? current.values
        : { defaultRepo: "", selectedLogin: "" };
    },
  });

  server.handle(accountRpc, handlers.account);
  server.handle(detectRepoRpc, handlers.detectRepo);
  server.handle(reposRpc, handlers.repos);
  server.handle(tasksRpc, handlers.tasks);
  server.handle(taskRpc, handlers.task);
  server.handle(pullByBranchRpc, handlers.pullByBranch);
  server.handle(pullFactsRpc, handlers.pullFacts);
  server.handle(repoFactsRpc, handlers.repoFacts);
  server.handle(avatarRpc, handlers.avatar);
  server.handle(boardsRpc, handlers.boards);
  server.handle(boardRpc, handlers.board);
  server.handle(createIssueRpc, handlers.createIssue);
  server.handle(commentRpc, handlers.comment);
  server.handle(setStateRpc, handlers.setState);
  server.handle(updateTaskRpc, handlers.updateTask);
  server.handle(setLabelsRpc, handlers.setLabels);
  server.handle(setAssigneesRpc, handlers.setAssignees);
  server.handle(setReviewersRpc, handlers.setReviewers);
  server.handle(reviewRpc, handlers.review);
  server.handle(mergeRpc, handlers.merge);
  server.handle(searchAttachmentRpc, handlers.searchAttachment);

  return () => {};
}
