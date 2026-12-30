import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeUrl, type Reply, type Transport } from "./gitea.ts";
import { createServerHandlers } from "./handlers.ts";
import {
  discoverLogins,
  parseGitRemoteUrl,
  parseTeaConfig,
  selectLogin,
  type ResolvedLogin,
} from "./tea-auth.ts";

const json = (value: unknown, total: number | null = null, status = 200): Reply => ({
  status,
  total,
  text: JSON.stringify(value),
});

const sampleTeaYaml = `
logins:
    - name: work
      url: https://git.work.example
      token: tea_work_tok
      default: false
      ssh_host: ssh.work.example
      user: alice
    - name: 'personal'
      url: "https://git.home.example/gitea/"
      token: "tea_home_tok"
      default: true
      ssh_host: git.home.example
      user: bob
    - name: insecure
      url: http://plain.example
      token: should_be_skipped
preferences:
    editor: false
`;

test("accepts only plain https addresses", () => {
  assert.equal(normalizeUrl(" git.test/gitea/api/v1/ "), "https://git.test/gitea");
  assert.throws(() => normalizeUrl("http://git.test"));
  assert.throws(() => normalizeUrl("https://me:pw@git.test"));
});

test("parses tea config.yml logins, skips http URLs, and stops at preferences", () => {
  const entries = parseTeaConfig(sampleTeaYaml);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0], {
    name: "work",
    url: "https://git.work.example",
    token: "tea_work_tok",
    user: "alice",
    sshHost: "ssh.work.example",
    isDefault: false,
  });
  assert.deepEqual(entries[1], {
    name: "personal",
    url: "https://git.home.example/gitea",
    token: "tea_home_tok",
    user: "bob",
    sshHost: "git.home.example",
    isDefault: true,
  });
});

test("discovers tea logins with host-specific env override and GITEA_URL fallback", async () => {
  const result = await discoverLogins({
    configPaths: ["/virtual/missing.yml", "/virtual/config.yml"],
    readFileFn: async (path) => {
      if (path === "/virtual/config.yml") return sampleTeaYaml;
      const err = new Error("missing") as NodeJS.ErrnoException;
      err.code = "ENOENT";
      throw err;
    },
    env: {
      GITEA_TOKEN_GIT_WORK_EXAMPLE: "env_override_tok",
      GITEA_URL: "https://git.extra.example",
      GITEA_TOKEN: "env_extra_tok",
    },
  });

  assert.equal(result.logins.length, 3);
  assert.equal(result.logins[0].source, "env");
  assert.equal(result.logins[0].token, "env_override_tok");
  assert.equal(result.logins[1].source, "tea");
  assert.equal(result.logins[1].token, "tea_home_tok");
  assert.equal(result.logins[2].url, "https://git.extra.example");
  assert.equal(result.logins[2].source, "env");

  // selectLogin prefers explicit match, then default, then first
  assert.equal(selectLogin(result.logins, "work")?.name, "work");
  assert.equal(selectLogin(result.logins, "")?.name, "personal");
  assert.equal(selectLogin(result.logins, "nonexistent")?.name, "personal");
});

test("parses git remote URLs across HTTPS, SCP SSH, and ssh:// with port", () => {
  assert.deepEqual(parseGitRemoteUrl("https://git.example.com/acme/app.git"), {
    host: "git.example.com",
    repo: "acme/app",
  });
  assert.deepEqual(parseGitRemoteUrl("git@git.example.com:acme/app.git"), {
    host: "git.example.com",
    repo: "acme/app",
  });
  assert.deepEqual(parseGitRemoteUrl("ssh://git@git.example.com:2222/acme/app"), {
    host: "git.example.com",
    repo: "acme/app",
  });
  assert.equal(parseGitRemoteUrl("not-a-remote"), null);
});

test("account RPC never leaks tokens and respects selectedLogin", async () => {
  const logins: ResolvedLogin[] = [
    {
      name: "work",
      url: "https://git.work.example",
      login: "alice",
      token: "super_secret_1",
      sshHost: "git.work.example",
      isDefault: true,
      source: "tea",
    },
    {
      name: "extra",
      url: "https://git.extra.example",
      login: "",
      token: "super_secret_2",
      sshHost: "git.extra.example",
      isDefault: false,
      source: "env",
    },
  ];
  const transport: Transport = async (url) => {
    if (url.pathname.endsWith("/user")) return json({ login: "resolved-user" });
    return json([]);
  };
  const handlers = createServerHandlers({
    transport,
    discover: async () => ({ logins, checkedPaths: ["/virtual/config.yml"] }),
    readHostSettings: async () => ({ defaultRepo: "", selectedLogin: "extra" }),
    detectRepo: async (cwd) => (cwd === "/repo" ? { repo: "acme/app", loginName: "work" } : null),
  });

  const status = await handlers.account();
  assert.equal(status.ok, true);
  if (!status.ok) return;
  assert.deepEqual(status.value.active, {
    name: "extra",
    url: "https://git.extra.example",
    login: "resolved-user",
    source: "env",
  });
  assert.equal(JSON.stringify(status).includes("super_secret"), false);
  assert.deepEqual(await handlers.detectRepo({ cwd: "/repo" }), {
    ok: true,
    value: { repo: "acme/app", loginName: "work" },
  });
});

test("formats attachment search items using auto-discovered login", async () => {
  const logins: ResolvedLogin[] = [
    {
      name: "default",
      url: "https://git.test",
      login: "ann",
      token: "t",
      sshHost: "git.test",
      isDefault: true,
      source: "tea",
    },
  ];
  const transport: Transport = async () =>
    json([
      {
        number: 42,
        title: "Fix login timeout",
        body: "Repro steps here",
        state: "open",
        html_url: "https://git.test/acme/app/pulls/42",
        updated_at: "2026-12-01T00:00:00Z",
        user: { login: "ann" },
        labels: [{ id: 1, name: "bug", color: "d73a4a" }],
        repository: { full_name: "acme/app" },
        pull_request: { merged: false, draft: false },
      },
    ]);
  const handlers = createServerHandlers({
    transport,
    discover: async () => ({ logins, checkedPaths: [] }),
    readHostSettings: async () => ({ defaultRepo: "acme/app", selectedLogin: "" }),
  });

  const attachments = await handlers.searchAttachment({ query: "login" });
  assert.equal(attachments.items.length, 1);
  assert.equal(attachments.items[0].id, "acme/app#42");
  assert.equal(attachments.items[0].resourceType, "pull_request");
  assert.equal(attachments.items[0].text.includes("Repro steps here"), true);
});

test("updateTask RPC patches task and returns errors cleanly", async () => {
  const logins: ResolvedLogin[] = [
    {
      name: "default",
      url: "https://git.test",
      login: "ann",
      token: "t",
      sshHost: "git.test",
      isDefault: true,
      source: "tea",
    },
  ];
  const calls: { method: string; path: string; body: unknown }[] = [];
  const transport: Transport = async (url, _token, options) => {
    const method = options?.method ?? "GET";
    calls.push({ method, path: url.pathname, body: options?.body });
    if (method === "GET") return json({ number: 5, title: "Old", body: "Old body", state: "open" });
    return json({ number: 5 });
  };
  const handlers = createServerHandlers({
    transport,
    discover: async () => ({ logins, checkedPaths: [] }),
    readHostSettings: async () => ({ defaultRepo: "", selectedLogin: "" }),
  });

  assert.deepEqual(
    await handlers.updateTask({
      kind: "pulls",
      repo: "acme/app",
      number: 5,
      title: "New",
      body: "",
    }),
    { ok: true, value: null },
  );
  assert.equal(calls[1].method, "PATCH");
  assert.equal(calls[1].path.endsWith("/repos/acme/app/pulls/5"), true);
  assert.deepEqual(calls[1].body, { title: "New", body: "" });

  const bad = await handlers.updateTask({
    kind: "issues",
    repo: "acme/app",
    number: 5,
    title: "   ",
  });
  assert.equal(bad.ok, false);
});
