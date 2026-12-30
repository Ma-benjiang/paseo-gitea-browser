import type { Filters, Kind, Result } from "../shared/protocol";

export function unwrapResult<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "发生未知错误。";
}

/** Runs at most `limit` jobs concurrently so a list page does not flood Gitea. */
export function limiter(limit: number): <T>(job: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (job) => {
    if (active >= limit) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      active++;
    }
    try {
      return await job();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

export const pullFactsQueue = limiter(6);
export const pullByBranchQueue = limiter(4);
export const avatarQueue = limiter(4);

export const giteaKeys = {
  all: ["gitea"] as const,
  account: (hostId: string) => ["gitea", hostId, "account"] as const,
  repos: (hostId: string) => ["gitea", hostId, "repos"] as const,
  tasks: (hostId: string, filters: Filters, page: number) =>
    ["gitea", hostId, "tasks", filters, page] as const,
  task: (hostId: string, kind: Kind, repo: string, number: number) =>
    ["gitea", hostId, "task", kind, repo, number] as const,
  pullFacts: (hostId: string, repo: string, number: number, updatedAt: number) =>
    ["gitea", hostId, "pullFacts", repo, number, updatedAt] as const,
  pullByBranch: (hostId: string, cwd: string, branch: string) =>
    ["gitea", hostId, "pullByBranch", cwd, branch] as const,
  repoFacts: (hostId: string, repo: string) => ["gitea", hostId, "repoFacts", repo] as const,
  avatar: (hostId: string, url: string) => ["gitea", hostId, "avatar", url] as const,
  boards: (hostId: string, repo: string) => ["gitea", hostId, "boards", repo] as const,
  board: (hostId: string, repo: string, id: number) => ["gitea", hostId, "board", repo, id] as const,
};
