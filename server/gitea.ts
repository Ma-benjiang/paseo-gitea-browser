// Gitea API client: shared HTTPS transport with strict TLS, system CA trust, and no redirects.
import { Agent, request as open } from "node:https";
import * as tls from "node:tls";
import type { Kind } from "../shared/protocol.ts";

const TIMEOUT_MS = 15_000;
const MAX_BYTES = 16 * 1024 * 1024;
const REPO_PAGE_SIZE = 50;
const MAX_REPOS = 499;

export type Server = { url: string; token: string };
export type Reply = { status: number; total: number | null; text: string };
/** `binary` answers carry base64 in `text`. An empty token sends none. */
export type Call = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  binary?: boolean;
};
export type Transport = (url: URL, token: string, call?: Call) => Promise<Reply>;

/** The address as a bare https base URL, or an error for the person who typed it. */
export function normalizeUrl(input: string): string {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new Error("网址格式不正确，例如 https://git.example.com");
  }
  if (url.protocol !== "https:") {
    throw new Error("网址必须使用 https://，否则 token 会以明文传输。");
  }
  if (url.username || url.password) {
    throw new Error("网址不可包含账号或密码。");
  }
  return url.origin + url.pathname.replace(/\/+$/, "").replace(/\/api\/v1$/, "");
}

let agent: Agent | undefined;
/** Node ignores the operating system's certificates by default, which is where a private CA lives. */
function trustingAgent(): Agent {
  if (!agent) {
    const getCAs = (
      tls as unknown as {
        getCACertificates?: (type: "default" | "system") => string[];
      }
    ).getCACertificates;
    const ca =
      typeof getCAs === "function"
        ? [...getCAs("default"), ...getCAs("system")]
        : undefined;
    agent = new Agent(ca ? { keepAlive: true, ca } : { keepAlive: true });
  }
  return agent;
}

/** Never follows redirects: that could carry the token to another server. */
export const httpsTransport: Transport = (
  url,
  token,
  { method = "GET", body, binary = false } = {},
) =>
  new Promise((resolve, reject) => {
    const headers: Record<string, string> = { Accept: binary ? "*/*" : "application/json" };
    if (token) headers.Authorization = `token ${token}`;
    const payload = body === undefined ? undefined : JSON.stringify(body);
    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = String(new TextEncoder().encode(payload).length);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, TIMEOUT_MS);
    const settleDone = () => clearTimeout(timer);
    const request = open(
      url,
      {
        method,
        agent: trustingAgent(),
        headers,
        signal: controller.signal,
      },
      (response) => {
        let text = "";
        response.setEncoding(binary ? "base64" : "utf8");
        response.on("error", (err) => {
          settleDone();
          reject(err);
        });
        response.on("data", (chunk) => {
          text += chunk;
          if (text.length > MAX_BYTES) request.destroy(new Error("响应过大"));
        });
        response.on("end", () => {
          settleDone();
          const count = Number(response.headers["x-total-count"] ?? NaN);
          resolve({
            status: response.statusCode ?? 0,
            total: Number.isFinite(count) ? count : null,
            text,
          });
        });
      },
    );
    request.on("error", (err) => {
      settleDone();
      reject(err);
    });
    request.end(payload);
  });

/** Gitea explains most refusals in `message`. */
function reason(text: string): string {
  try {
    const { message } = JSON.parse(text) as { message?: unknown };
    return typeof message === "string" ? message.slice(0, 300) : "";
  } catch {
    return "";
  }
}

export function statusMessage({ status, text }: Reply, writing = false): string {
  const said = reason(text);
  if (writing && status === 403) {
    return `Gitea 拒绝写入。请确认账号有权限，而且 token 有 repository 和 issue 的写入权限。${said && `（${said}）`}`;
  }
  if (status === 405) return `Gitea 当前不允许这个操作。${said && `（${said}）`}`;
  if (status === 409) return `数据已经变化，请刷新后再试。${said && `（${said}）`}`;
  if (status === 422) return `Gitea 不接受这个内容。${said && `（${said}）`}`;
  if (status === 401) return "Gitea 拒绝了 token，可能已过期或被删除。请重新连接。";
  if (status === 403) return `token 权限不足。${said && `（${said}）`}`;
  if (status === 404) return "找不到数据，或账号没有权限查看。";
  if (status >= 300 && status < 400) return "Gitea 要求重定向。请改用最终网址连接。";
  return `Gitea 返回 HTTP ${status}${said && `：${said}`}`;
}

function networkMessage(error: unknown, host: string): string {
  const { code = "", name = "", message = "" } = error as {
    code?: string;
    name?: string;
    message?: string;
  };
  if (name === "AbortError" || name === "TimeoutError") return `${host} 超时没有响应。`;
  if (/CERT|UNABLE_TO|ERR_TLS/.test(code)) {
    return `不信任 ${host} 的证书（${code}）。请将 CA 导入操作系统。`;
  }
  return `无法连接到 ${host}（${code || message}）。`;
}

export type Params = Record<string, string | number | undefined>;

export async function call(
  transport: Transport,
  server: Server,
  path: string,
  params: Params = {},
  options: Call = {},
): Promise<Reply> {
  const url = new URL(`${server.url}/api/v1${path}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") url.searchParams.set(key, String(value));
  }
  let reply: Reply;
  try {
    reply = await transport(url, server.token, options);
  } catch (error) {
    throw new Error(networkMessage(error, url.host));
  }
  const writing = (options.method ?? "GET") !== "GET";
  if (reply.status < 200 || reply.status > 299) {
    throw new Error(statusMessage(reply, writing));
  }
  return reply;
}

export async function readJson<T>(
  transport: Transport,
  server: Server,
  path: string,
  params: Params = {},
): Promise<{ data: T; total: number | null }> {
  const { text, total } = await call(transport, server, path, params);
  try {
    return { data: JSON.parse(text) as T, total };
  } catch {
    throw new Error(`${new URL(server.url).host} 的响应不是 JSON，请确认网址是 Gitea。`);
  }
}

export function repoPath(fullName: string): string {
  const parts = fullName.split("/");
  if (
    parts.length !== 2 ||
    parts.some((part) => !/^[\w.-]+$/.test(part) || /^\.+$/.test(part))
  ) {
    throw new Error("repo 名称不正确。");
  }
  return `/repos/${parts.join("/")}`;
}

export function itemPath(repo: string, kind: Kind, number: number): string {
  if (!Number.isSafeInteger(number) || number < 1) throw new Error("编号不正确。");
  return `${repoPath(repo)}/${kind}/${number}`;
}

export function createClient(transport: Transport) {
  const read = <T>(server: Server, path: string, params: Params = {}) =>
    readJson<T>(transport, server, path, params);

  return {
    async login(server: Server): Promise<string> {
      const { data } = await read<{ login?: unknown }>(server, "/user");
      if (typeof data?.login !== "string") throw new Error("这个网址不像 Gitea 服务器。");
      return data.login;
    },

    /** Most recently updated first. */
    async repos(server: Server): Promise<string[]> {
      const names: string[] = [];
      for (let page = 1; names.length < MAX_REPOS; page++) {
        const { data } = await read<{ data?: { full_name: string }[] | null }>(
          server,
          "/repos/search",
          {
            sort: "updated",
            order: "desc",
            limit: REPO_PAGE_SIZE,
            page,
          },
        );
        const batch = data.data ?? [];
        names.push(...batch.map((repo) => repo.full_name));
        // The server may cap pages below what was asked, so only an empty page ends the list.
        if (batch.length === 0) break;
      }
      return [...new Set(names)].slice(0, MAX_REPOS);
    },
  };
}
