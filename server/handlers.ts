// RPC handlers backing the Gitea Browser plugin using automatic `tea` CLI / env discovery.
import type { RpcInput } from "@getpaseo/plugin";
import { createClient, type Server, type Transport } from "./gitea.ts";
import { createTasks, type RawPullListItem } from "./tasks.ts";
import {
  detectBranchFromCwd,
  detectRepoFromCwd,
  selectLogin,
  type DiscoveryResult,
  type ResolvedLogin,
} from "./tea-auth.ts";
import {
  formatAttachmentSnapshot,
  isLookupBranch,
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
  pullByBranchRpc,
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
  Task,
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
  detectBranch?: (cwd: string) => Promise<string | null>;
}

const MAX_CACHE_ENTRIES = 200;
const DETECT_REPO_TTL_MS = 60_000;
const PULL_LIST_TTL_MS = 20_000;

type CacheEntry<T> = { value: T; expiresAt: number };

function setBoundedCache<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.has(key)) map.delete(key);
  while (map.size >= MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  map.set(key, value);
}

export function createServerHandlers({
  transport,
  discover,
  readHostSettings,
  detectRepo = detectRepoFromCwd,
  detectBranch = detectBranchFromCwd,
}: ServerHandlersDeps) {
  const gitea = createClient(transport);
  const tasks = createTasks(transport);
  const usernameCache = new Map<string, string>();
  const detectRepoCache = new Map<
    string,
    CacheEntry<{ repo: string; loginName: string | null } | null>
  >();
  const detectRepoInFlight = new Map<
    string,
    Promise<{ repo: string; loginName: string | null } | null>
  >();
  const pullListCache = new Map<string, CacheEntry<RawPullListItem[]>>();
  const pullListInFlight = new Map<string, Promise<RawPullListItem[]>>();

  async function cachedDetectRepo(
    cwd: string,
    logins: ResolvedLogin[],
    fresh = false,
  ): Promise<{ repo: string; loginName: string | null } | null> {
    const loginsKey = logins.map((entry) => `${entry.name}@${entry.url}`).join(",");
    const key = `${cwd}\0${loginsKey}`;
    if (!fresh) {
      const cached = detectRepoCache.get(key);
      if (cached && cached.expiresAt > Date.now()) return cached.value;
      const inFlight = detectRepoInFlight.get(key);
      if (inFlight) return inFlight;
    }
    const pending = detectRepo(cwd, logins).then((value) => {
      setBoundedCache(detectRepoCache, key, {
        value,
        expiresAt: Date.now() + DETECT_REPO_TTL_MS,
      });
      return value;
    });
    if (!fresh) {
      detectRepoInFlight.set(key, pending);
    }
    try {
      return await pending;
    } finally {
      if (detectRepoInFlight.get(key) === pending) {
        detectRepoInFlight.delete(key);
      }
    }
  }

  async function cachedListPulls(
    server: Server,
    repo: string,
    state: "open" | "closed",
    maxPages: number,
    fresh = false,
  ): Promise<RawPullListItem[]> {
    const key = `${server.url}|${repo}|${state}`;
    if (!fresh) {
      const cached = pullListCache.get(key);
      if (cached && cached.expiresAt > Date.now()) return cached.value;
      const inFlight = pullListInFlight.get(key);
      if (inFlight) return inFlight;
    }
    const pending = tasks.listPulls(server, repo, state, maxPages).then((value) => {
      setBoundedCache(pullListCache, key, {
        value,
        expiresAt: Date.now() + PULL_LIST_TTL_MS,
      });
      return value;
    });
    if (!fresh) {
      pullListInFlight.set(key, pending);
    }
    try {
      return await pending;
    } finally {
      if (pullListInFlight.get(key) === pending) {
        pullListInFlight.delete(key);
      }
    }
  }

  function invalidatePullListCache(repo: string): void {
    const marker = `|${repo}|`;
    for (const key of pullListCache.keys()) {
      if (key.includes(marker)) pullListCache.delete(key);
    }
    for (const key of pullListInFlight.keys()) {
      if (key.includes(marker)) pullListInFlight.delete(key);
    }
  }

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
        return cachedDetectRepo(cwd, logins);
      }),

    pullByBranch: ({ cwd, branch, fresh }: RpcInput<typeof pullByBranchRpc>) =>
      settle<Task | null>(async () => {
        const cleanCwd = cwd.trim();
        if (!cleanCwd) return null;
        const resolvedBranch = branch?.trim() || (await detectBranch(cleanCwd)) || "";
        if (!isLookupBranch(resolvedBranch)) return null;
        const [{ logins }, settings] = await Promise.all([discover(), readHostSettings()]);
        const selected = selectLogin(logins, settings.selectedLogin);
        if (!selected) return null;
        const detected = await cachedDetectRepo(cleanCwd, logins, Boolean(fresh));
        if (!detected) return null;
        const matchedLogin = detected.loginName
          ? logins.find((entry) => entry.name === detected.loginName)
          : null;
        if (matchedLogin && matchedLogin.url !== selected.url) return null;
        const server: Server = { url: selected.url, token: selected.token };
        return tasks.findPullByBranch(server, detected.repo, resolvedBranch, (state, maxPages) =>
          cachedListPulls(server, detected.repo, state, maxPages, Boolean(fresh)),
        );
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
      settle(async () => {
        await tasks.setState((await requireServer()).server, kind, { repo, number }, state);
        invalidatePullListCache(repo);
        return null;
      }),

    updateTask: ({ kind, repo, number, title, body }: RpcInput<typeof updateTaskRpc>) =>
      settle(async () => {
        await tasks.update(
          (await requireServer()).server,
          kind,
          { repo, number },
          { title, body },
        );
        invalidatePullListCache(repo);
        return null;
      }),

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
      settle(async () => {
        await tasks.merge((await requireServer()).server, { repo, number }, options);
        invalidatePullListCache(repo);
        return null;
      }),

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
