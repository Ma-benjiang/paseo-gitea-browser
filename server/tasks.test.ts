import assert from "node:assert/strict";
import { test } from "node:test";
import type { Call, Reply, Transport } from "./gitea.ts";
import { createTasks, matchPullByBranch, reviewersOf, type RawPullListItem } from "./tasks.ts";
import type { Filters } from "../shared/protocol.ts";

const json = (value: unknown, total: number | null = null, status = 200): Reply => ({
  status,
  total,
  text: JSON.stringify(value),
});
const raw = (number: number, more: object = {}) => ({
  number,
  title: `T${number}`,
  body: `Body ${number}`,
  state: "open",
  html_url: `https://git.test/a/b/pulls/${number}`,
  updated_at: "2026-12-01T00:00:00Z",
  user: { login: "ann" },
  repository: { full_name: "a/b" },
  pull_request: { merged: false, draft: number % 2 === 0 },
  ...more,
});
const filters = (next: Partial<Filters>): Filters => ({
  kind: "pulls",
  state: "open",
  repo: null,
  text: "",
  draft: null,
  author: null,
  assignee: null,
  reviewer: null,
  reviewedBy: null,
  mentions: null,
  labels: [],
  ...next,
});

const server = { url: "https://git.test", token: "t" };

function setup(answer: (url: URL, call: Call) => Reply) {
  const seen: { path: string; method: string; body: unknown; token: string }[] = [];
  const transport: Transport = async (url, token, call = {}) => {
    seen.push({
      path: url.pathname.replace("/api/v1", "") + url.search,
      method: call.method ?? "GET",
      body: call.body,
      token,
    });
    return answer(url, call);
  };
  return { tasks: createTasks(transport), seen };
}

test("lets Gitea filter when it can", async () => {
  const { tasks, seen } = setup(() => json([raw(1)], 61));
  const one = await tasks.list(
    server,
    "ann",
    filters({ repo: "a/b", author: "@me", labels: ["x", "y"] }),
    2,
  );
  assert.equal(one.total, 61);
  assert.equal(one.partial, false);
  assert.equal(
    seen[0].path,
    "/repos/a/b/issues?type=pulls&state=open&labels=x%2Cy&created_by=ann&limit=30&page=2",
  );
  await tasks.list(server, "ann", filters({ reviewer: "@me" }), 1);
  assert.equal(
    seen[1].path,
    "/repos/issues/search?type=pulls&state=open&review_requested=true&limit=30&page=1",
  );
  await assert.rejects(() => tasks.list(server, "ann", filters({ reviewer: "bob" }), 1));
});

test("filters here what Gitea cannot, and says when it stopped early", async () => {
  const rows = Array.from({ length: 50 }, (_, index) => raw(index + 1));
  const { tasks, seen } = setup((url) => json(url.searchParams.get("page") === "3" ? [] : rows, 100));
  const drafts = await tasks.list(server, "ann", filters({ draft: true }), 2);
  assert.equal(drafts.total, 50);
  assert.equal(drafts.items.length, 20);
  assert.equal(drafts.partial, false);
  assert.equal(seen.length, 2);

  const endless = setup(() => json(rows, 9000));
  const some = await endless.tasks.list(server, "ann", filters({ draft: true }), 1);
  assert.equal(some.partial, true);
  assert.equal(endless.seen.length, 10);
});

test("keeps the last verdict of each reviewer", () => {
  const review = (id: number, login: string, state: string, dismissed = false) => ({
    id,
    state,
    dismissed,
    user: { login },
    submitted_at: "",
  });
  const found = reviewersOf(
    [
      review(3, "bob", "COMMENT"),
      review(1, "bob", "APPROVED"),
      review(2, "cat", "REQUEST_CHANGES", true),
      review(4, "ann", "COMMENT"),
      review(5, "dan", "APPROVED"),
    ],
    [{ login: "dan" }],
    "ann",
  );
  assert.deepEqual(
    found.map(({ user, verdict }) => [user.login, verdict]),
    [
      ["bob", "approved"],
      ["dan", "waiting"],
    ],
  );
});

test("writes exactly what was asked", async () => {
  const { tasks, seen } = setup((_, call) =>
    call.method === "POST" ? json({ number: 9 }, null, 201) : { status: 204, total: null, text: "" },
  );
  const at = { repo: "a/b", number: 7 };
  assert.deepEqual(
    await tasks.createIssue(server, "a/b", {
      title: " T ",
      body: "B",
      labels: [1],
      assignees: ["ann"],
    }),
    { repo: "a/b", number: 9 },
  );
  await tasks.comment(server, at, "hi");
  await tasks.setState(server, "pulls", at, "closed");
  await tasks.setLabels(server, at, []);
  await tasks.setAssignees(server, at, []);
  await tasks.setReviewers(server, at, ["bob"], ["cat"]);
  await tasks.review(server, at, "APPROVED", "", "abc");
  await tasks.merge(server, at, {
    style: "squash",
    sha: "abc",
    deleteBranch: true,
    whenChecksSucceed: false,
  });
  assert.deepEqual(
    seen.map(({ method, path, body }) => [method, path, body]),
    [
      ["POST", "/repos/a/b/issues", { title: "T", body: "B", labels: [1], assignees: ["ann"] }],
      ["POST", "/repos/a/b/issues/7/comments", { body: "hi" }],
      ["PATCH", "/repos/a/b/pulls/7", { state: "closed" }],
      ["PUT", "/repos/a/b/issues/7/labels", { labels: [] }],
      ["PATCH", "/repos/a/b/issues/7", { assignees: [] }],
      ["POST", "/repos/a/b/pulls/7/requested_reviewers", { reviewers: ["bob"] }],
      ["DELETE", "/repos/a/b/pulls/7/requested_reviewers", { reviewers: ["cat"] }],
      ["POST", "/repos/a/b/pulls/7/reviews", { event: "APPROVED", body: "", commit_id: "abc" }],
      [
        "POST",
        "/repos/a/b/pulls/7/merge",
        {
          do: "squash",
          head_commit_id: "abc",
          delete_branch_after_merge: true,
          merge_when_checks_succeed: false,
        },
      ],
    ],
  );
});

test("refuses bad writes before they leave, and explains a read-only token", async () => {
  const { tasks, seen } = setup(() => json({ message: "token scope" }, null, 403));
  const at = { repo: "a/b", number: 7 };
  await assert.rejects(() => tasks.comment(server, at, " "));
  await assert.rejects(() => tasks.comment(server, { repo: "../b", number: 7 }, "x"));
  await assert.rejects(() =>
    tasks.merge(server, at, {
      style: "merge",
      sha: "",
      deleteBranch: false,
      whenChecksSucceed: false,
    }),
  );
  await assert.rejects(() => tasks.review(server, at, "REQUEST_CHANGES", "", "a"));
  assert.equal(seen.length, 0);
  await assert.rejects(
    () => tasks.comment(server, at, "x"),
    (err: unknown) =>
      err instanceof Error && err.message.includes("写入权限") && err.message.includes("token scope"),
  );
});

test("fetches pictures only from the server, without the token", async () => {
  const { tasks, seen } = setup(() => ({ status: 200, total: null, text: "iVBORw0" }));
  assert.equal(
    await tasks.avatar(server, "https://git.test/avatars/1"),
    "data:image/png;base64,iVBORw0",
  );
  assert.equal(seen[0].token, "");
  assert.equal(await tasks.avatar(server, "https://other.test/avatars/1"), null);
  assert.equal(seen.length, 1);
});

test("searches open items using defaultRepo when query has no repo prefix", async () => {
  const { tasks, seen } = setup(() => json([raw(12)]));
  const matches = await tasks.searchItems(server, "login", "org/app");
  assert.equal(matches.length, 1);
  assert.equal(matches[0].task.number, 12);
  assert.equal(matches[0].body, "Body 12");
  assert.equal(seen[0].path, "/repos/org/app/issues?state=open&q=login&limit=20&page=1");
});

test("marks truncated body in detail and protects it on update", async () => {
  const longBody = "x".repeat(40_001);
  const normal = setup((url) => {
    if (url.pathname.endsWith("/issues/7")) return json(raw(7, { body: "short" }));
    return json([]);
  });
  const normalDetail = await normal.tasks.detail(server, "issues", { repo: "a/b", number: 7 });
  assert.equal(normalDetail.bodyTruncated, false);
  assert.equal(normalDetail.body, "short");

  const truncated = setup((url, call) => {
    if (call.method === "PATCH") return { status: 200, total: null, text: "{}" };
    if (url.pathname.endsWith("/issues/7")) return json(raw(7, { body: longBody }));
    return json([]);
  });
  const truncatedDetail = await truncated.tasks.detail(server, "issues", {
    repo: "a/b",
    number: 7,
  });
  assert.equal(truncatedDetail.bodyTruncated, true);
  assert.equal(truncatedDetail.body.includes("内容过长"), true);

  // Reject body updates containing truncation sentinel or targeting truncated remote body
  const writesBefore = truncated.seen.filter((s) => s.method === "PATCH").length;
  await assert.rejects(() =>
    truncated.tasks.update(server, "issues", { repo: "a/b", number: 7 }, { body: truncatedDetail.body }),
  );
  await assert.rejects(() =>
    truncated.tasks.update(server, "issues", { repo: "a/b", number: 7 }, { body: "" }),
  );
  await assert.rejects(() =>
    truncated.tasks.update(server, "issues", { repo: "a/b", number: 7 }, { body: "new text" }),
  );
  assert.equal(truncated.seen.filter((s) => s.method === "PATCH").length, writesBefore);

  // Title-only edit on truncated item skips body check and sends only title
  await truncated.tasks.update(
    server,
    "pulls",
    { repo: "a/b", number: 7 },
    { title: "  Renamed  " },
  );
  const lastPatch = truncated.seen.filter((s) => s.method === "PATCH").pop();
  assert.deepEqual([lastPatch?.path, lastPatch?.body], [
    "/repos/a/b/pulls/7",
    { title: "Renamed" },
  ]);
});

test("updates PR/Issue title and allows clearing normal description", async () => {
  const { tasks, seen } = setup((_url, call) => {
    if (call.method === "GET") return json(raw(7, { body: "existing body" }));
    return { status: 200, total: null, text: "{}" };
  });
  const at = { repo: "a/b", number: 7 };

  await tasks.update(server, "pulls", at, { title: " New title ", body: "Updated body" });
  await tasks.update(server, "issues", at, { body: "" });
  await assert.rejects(() => tasks.update(server, "issues", at, { title: "   " }));
  await assert.rejects(() => tasks.update(server, "issues", at, {}));

  assert.deepEqual(
    seen.filter((s) => s.method === "PATCH").map(({ path, body }) => [path, body]),
    [
      ["/repos/a/b/pulls/7", { title: "New title", body: "Updated body" }],
      ["/repos/a/b/issues/7", { body: "" }],
    ],
  );
});

const rawPull = (number: number, more: Partial<RawPullListItem> = {}): RawPullListItem => ({
  number,
  title: `PR ${number}`,
  state: "open",
  draft: false,
  merged: false,
  html_url: `https://git.test/acme/app/pulls/${number}`,
  updated_at: "2026-12-01T00:00:00Z",
  user: { login: "ann" },
  head: { label: "feat/demo", ref: "feat/demo", repo: { full_name: "acme/app" } },
  base: { label: "main", ref: "main", repo: { full_name: "acme/app" } },
  ...more,
});

test("matchPullByBranch skips forks, handles label fallback, and prefers open then merged", () => {
  const forkSameRef = rawPull(1, {
    head: { label: "bob:feat/x", ref: "feat/x", repo: { full_name: "bob/app" } },
  });
  const forkByLabelOnly = rawPull(2, {
    head: { label: "carol:feat/x" },
  });
  const sameRepoLabelOnly = rawPull(3, {
    state: "closed",
    merged: false,
    head: { label: "acme:feat/x" },
  });
  const sameRepoMerged = rawPull(4, {
    state: "closed",
    merged: true,
    head: { label: "feat/x", ref: "feat/x", repo: { full_name: "acme/app" } },
  });
  const sameRepoOpen = rawPull(5, {
    state: "open",
    head: { label: "feat/x", ref: "feat/x", repo: { full_name: "acme/app" } },
  });

  assert.equal(matchPullByBranch([forkSameRef, forkByLabelOnly], "acme/app", "feat/x"), null);
  assert.equal(
    matchPullByBranch([forkSameRef, sameRepoLabelOnly, sameRepoMerged], "acme/app", "feat/x")?.number,
    4,
  );
  assert.equal(
    matchPullByBranch(
      [forkSameRef, sameRepoLabelOnly, sameRepoMerged, sameRepoOpen],
      "acme/app",
      "feat/x",
    )?.number,
    5,
  );
  assert.equal(matchPullByBranch([sameRepoLabelOnly], "acme/app", "feat/x")?.number, 3);
});

test("findPullByBranch stops after open hit, falls back to closed, and handles missing updated_at", async () => {
  const openHit = setup(() =>
    json([
      rawPull(11, {
        draft: true,
        updated_at: undefined,
        created_at: undefined,
        head: { label: "feat/open", ref: "feat/open", repo: { full_name: "acme/app" } },
      }),
    ]),
  );
  const foundOpen = await openHit.tasks.findPullByBranch(server, "acme/app", "feat/open");
  assert.equal(foundOpen?.number, 11);
  assert.equal(foundOpen?.draft, true);
  assert.equal(foundOpen?.updatedAt, 0);
  assert.equal(openHit.seen.length, 1);
  assert.equal(openHit.seen[0].path, "/repos/acme/app/pulls?state=open&sort=recentupdate&limit=50&page=1");

  const fallback = setup((url) => {
    const state = url.searchParams.get("state");
    if (state === "open") return json([rawPull(12, { head: { label: "other", ref: "other", repo: { full_name: "acme/app" } } })]);
    return json([
      rawPull(20, { state: "closed", merged: false, head: { label: "feat/old", ref: "feat/old", repo: { full_name: "acme/app" } } }),
      rawPull(21, { state: "closed", merged_at: "2026-12-02T00:00:00Z", head: { label: "feat/old", ref: "feat/old", repo: { full_name: "acme/app" } } }),
    ]);
  });
  const foundMerged = await fallback.tasks.findPullByBranch(server, "acme/app", "feat/old");
  assert.equal(foundMerged?.number, 21);
  assert.equal(foundMerged?.merged, true);
  assert.equal(fallback.seen.length, 2);

  const skipped = setup(() => json([]));
  assert.equal(await skipped.tasks.findPullByBranch(server, "acme/app", "main"), null);
  assert.equal(await skipped.tasks.findPullByBranch(server, "acme/app", "MASTER"), null);
  assert.equal(await skipped.tasks.findPullByBranch(server, "acme/app", "HEAD"), null);
  assert.equal(skipped.seen.length, 0);
});
