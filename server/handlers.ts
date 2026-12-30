// RPC handlers backing the Gitea Browser plugin using automatic `tea` CLI / env discovery.
import type { RpcInput } from "@getpaseo/plugin";
import { createClient, type Server, type Transport } from "./gitea.ts";
import { createTasks } from "./tasks.ts";
import {
  detectRepoFromCwd,
  selectLogin,
  type DiscoveryResult,
  type ResolvedLogin,
} from "./tea-auth.ts";
import {
  formatAttachmentSnapshot,
  keyOf,
  kindOfTask,
  TONE_TEXT,
  toneOf,
} from "../shared/helpers.ts";
import type {
  AccountStatus,
  avatarRpc,
  boardRpc,
  boardsRpc,
  commentRpc,
  createIssueRpc,
  detectRepoRpc,
  mergeRpc,
  pullFactsRpc,
  repoFactsRpc,
  reposRpc,
  Result,
  reviewRpc,
  searchAttachmentRpc,
  setAssigneesRpc,
  setLabelsRpc,
  setReviewersRpc,
  setStateRpc,
  taskRpc,
  tasksRpc,
  updateTaskRpc,
} from "../shared/protocol.ts";

const NOT_CONFIGURED_MESSAGE =
  "未检测到 Gitea 登录配置。请在本机运行 tea login add 登录 Gitea，或设置 GITEA_URL / GITEA_TOKEN 环境变量。";

async function settle<T>(run: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "发生未知错误。",
    };
  }
}

export interface HostSettingsSnapshot {
  defaultRepo: string;
  selectedLogin: string;
}

export interface ServerHandlersDeps {
  transport: Transport;
  discover: () => Promise<DiscoveryResult>;
  readHostSettings: () => Promise<HostSettingsSnapshot>;
  detectRepo?: (
    cwd: string,
    logins: ResolvedLogin[],
  ) => Promise<{ repo: string; loginName: string | null } | null>;
}

export function createServerHandlers({
  transport,
  discover,
  readHostSettings,
  detectRepo = detectRepoFromCwd,
}: ServerHandlersDeps) {
  const gitea = createClient(transport);
  const tasks = createTasks(transport);
  const usernameCache = new Map<string, string>();

  async function resolveUsername(entry: ResolvedLogin): Promise<string> {
    if (entry.login) return entry.login;
    const key = `${entry.url}#${entry.name}`;
    const cached = usernameCache.get(key);
    if (cached) return cached;
    try {
      const login = await gitea.login({ url: entry.url, token: entry.token });
      usernameCache.set(key, login);
      return login;
    } catch {
      return "";
    }
  }

  async function requireServer(): Promise<{ server: Server; login: string }> {
    const [{ logins }, settings] = await Promise.all([discover(), readHostSettings()]);
    const selected = selectLogin(logins, settings.selectedLogin);
    if (!selected) throw new Error(NOT_CONFIGURED_MESSAGE);
    const login = await resolveUsername(selected);
    return { server: { url: selected.url, token: selected.token }, login };
  }

  const done = async (work: Promise<void>) => {
    await work;
    return null;
  };

  return {
    account: () =>
      settle<AccountStatus>(async () => {
        const [{ logins, checkedPaths }, settings] = await Promise.all([
          discover(),
          readHostSettings(),
        ]);
        const selected = selectLogin(logins, settings.selectedLogin);
        const sanitized = await Promise.all(
          logins.map(async (entry) => ({
            name: entry.name,
            url: entry.url,
            login: entry.login || (entry === selected ? await resolveUsername(entry) : ""),
            source: entry.source,
            isDefault: entry.isDefault,
          })),
        );
        const activeEntry = selected
          ? sanitized.find((item) => item.name === selected.name && item.url === selected.url) ??
            null
          : null;
        return {
          active: activeEntry
            ? {
                name: activeEntry.name,
                url: activeEntry.url,
                login: activeEntry.login || activeEntry.name,
                source: activeEntry.source,
              }
            : null,
          logins: sanitized,
          checkedPaths,
        };
      }),

    detectRepo: ({ cwd }: RpcInput<typeof detectRepoRpc>) =>
      settle(async () => {
        const { logins } = await discover();
        return detectRepo(cwd, logins);
      }),

    repos: (_input: RpcInput<typeof reposRpc>) =>
      settle(async () => gitea.repos((await requireServer()).server)),

    tasks: ({ filters, page }: RpcInput<typeof tasksRpc>) =>
      settle(async () => {
        const { server, login } = await requireServer();
        return tasks.list(server, login, filters, page);
      }),

    task: ({ kind, repo, number }: RpcInput<typeof taskRpc>) =>
      settle(async () => tasks.detail((await requireServer()).server, kind, { repo, number })),

    pullFacts: (target: RpcInput<typeof pullFactsRpc>) =>
      settle(async () => tasks.pullFacts((await requireServer()).server, target)),

    repoFacts: ({ repo }: RpcInput<typeof repoFactsRpc>) =>
      settle(async () => tasks.repoFacts((await requireServer()).server, repo)),

    avatar: ({ url }: RpcInput<typeof avatarRpc>) =>
      settle(async () => tasks.avatar((await requireServer()).server, url)),

    boards: ({ repo }: RpcInput<typeof boardsRpc>) =>
      settle(async () => tasks.boards((await requireServer()).server, repo)),

    board: ({ repo, id }: RpcInput<typeof boardRpc>) =>
      settle(async () => tasks.board((await requireServer()).server, repo, id)),

    createIssue: ({ repo, ...issue }: RpcInput<typeof createIssueRpc>) =>
      settle(async () => tasks.createIssue((await requireServer()).server, repo, issue)),

    comment: ({ body, repo, number }: RpcInput<typeof commentRpc>) =>
      settle(async () => done(tasks.comment((await requireServer()).server, { repo, number }, body))),

    setState: ({ kind, state, repo, number }: RpcInput<typeof setStateRpc>) =>
      settle(async () =>
        done(tasks.setState((await requireServer()).server, kind, { repo, number }, state)),
      ),

    updateTask: ({ kind, repo, number, title, body }: RpcInput<typeof updateTaskRpc>) =>
      settle(async () =>
        done(tasks.update((await requireServer()).server, kind, { repo, number }, { title, body })),
      ),

    setLabels: ({ labels, repo, number }: RpcInput<typeof setLabelsRpc>) =>
      settle(async () =>
        done(tasks.setLabels((await requireServer()).server, { repo, number }, labels)),
      ),

    setAssignees: ({ assignees, repo, number }: RpcInput<typeof setAssigneesRpc>) =>
      settle(async () =>
        done(tasks.setAssignees((await requireServer()).server, { repo, number }, assignees)),
      ),

    setReviewers: ({ add, remove, repo, number }: RpcInput<typeof setReviewersRpc>) =>
      settle(async () =>
        done(tasks.setReviewers((await requireServer()).server, { repo, number }, add, remove)),
      ),

    review: ({ event, body, sha, repo, number }: RpcInput<typeof reviewRpc>) =>
      settle(async () =>
        done(tasks.review((await requireServer()).server, { repo, number }, event, body, sha)),
      ),

    merge: ({ repo, number, ...options }: RpcInput<typeof mergeRpc>) =>
      settle(async () =>
        done(tasks.merge((await requireServer()).server, { repo, number }, options)),
      ),

    searchAttachment: async ({ query }: RpcInput<typeof searchAttachmentRpc>) => {
      const [{ logins }, settings] = await Promise.all([discover(), readHostSettings()]);
      const selected = selectLogin(logins, settings.selectedLogin);
      if (!selected) throw new Error(NOT_CONFIGURED_MESSAGE);
      const matches = await tasks.searchItems(
        { url: selected.url, token: selected.token },
        query,
        settings.defaultRepo,
      );
      return {
        items: matches.map(({ task, body }) => {
          const kind = kindOfTask(task);
          const id = keyOf(task);
          return {
            id,
            identifier: id,
            title: task.title,
            subtitle: `${TONE_TEXT[toneOf(task)]} · ${task.author.login}`,
            url: task.url,
            text: formatAttachmentSnapshot(task, body),
            resourceType: kind === "pulls" ? "pull_request" : "issue",
          };
        }),
      };
    },
  };
}
