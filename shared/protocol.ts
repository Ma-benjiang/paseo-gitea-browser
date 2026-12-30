import { defineAttachmentSource, defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const KindSchema = z.enum(["pulls", "issues"]);
export type Kind = z.infer<typeof KindSchema>;

export const StateSchema = z.enum(["open", "closed", "all"]);
export type State = z.infer<typeof StateSchema>;

export const FilterStateSchema = z.enum(["open", "closed", "merged", "all"]);
export type FilterState = z.infer<typeof FilterStateSchema>;

export const AccountSourceSchema = z.enum(["tea", "env"]);
export type AccountSource = z.infer<typeof AccountSourceSchema>;

export const DiscoveredLoginSchema = z.object({
  name: z.string(),
  url: z.string(),
  login: z.string(),
  source: AccountSourceSchema,
  isDefault: z.boolean(),
});
export type DiscoveredLogin = z.infer<typeof DiscoveredLoginSchema>;

export const AccountSchema = z.object({
  name: z.string(),
  url: z.string(),
  login: z.string(),
  source: AccountSourceSchema,
});
export type Account = z.infer<typeof AccountSchema>;

export const AccountStatusSchema = z.object({
  active: AccountSchema.nullable(),
  logins: z.array(DiscoveredLoginSchema),
  checkedPaths: z.array(z.string()),
});
export type AccountStatus = z.infer<typeof AccountStatusSchema>;

export const UserSchema = z.object({
  login: z.string(),
  name: z.string(),
  avatar: z.string(),
});
export type User = z.infer<typeof UserSchema>;

export const LabelSchema = z.object({
  id: z.number(),
  name: z.string(),
  color: z.string(),
});
export type Label = z.infer<typeof LabelSchema>;

export const FiltersSchema = z.object({
  kind: KindSchema,
  state: FilterStateSchema,
  repo: z.string().nullable(),
  text: z.string(),
  draft: z.boolean().nullable(),
  author: z.string().nullable(),
  assignee: z.string().nullable(),
  reviewer: z.string().nullable(),
  reviewedBy: z.string().nullable(),
  mentions: z.string().nullable(),
  labels: z.array(z.string()),
});
export type Filters = z.infer<typeof FiltersSchema>;

export const TaskSchema = z.object({
  repo: z.string(),
  number: z.number(),
  title: z.string(),
  state: z.string(),
  draft: z.boolean(),
  merged: z.boolean(),
  author: UserSchema,
  labels: z.array(LabelSchema),
  assignees: z.array(UserSchema),
  comments: z.number(),
  updatedAt: z.number(),
  url: z.string(),
});
export type Task = z.infer<typeof TaskSchema>;

export const TaskPageSchema = z.object({
  items: z.array(TaskSchema),
  total: z.number(),
  pageSize: z.number(),
  partial: z.boolean(),
});
export type TaskPage = z.infer<typeof TaskPageSchema>;

export const VerdictSchema = z.enum(["approved", "changes", "commented", "waiting"]);
export type Verdict = z.infer<typeof VerdictSchema>;

export const ReviewerSchema = z.object({
  user: UserSchema,
  verdict: VerdictSchema,
  team: z.boolean(),
});
export type Reviewer = z.infer<typeof ReviewerSchema>;

export const CheckStateSchema = z.enum(["success", "failure", "pending", "skipped"]);
export type CheckState = z.infer<typeof CheckStateSchema>;

export const CheckSchema = z.object({
  name: z.string(),
  state: CheckStateSchema,
  description: z.string(),
  url: z.string(),
});
export type Check = z.infer<typeof CheckSchema>;

export const PullFactsSchema = z.object({
  head: z.string(),
  base: z.string(),
  sha: z.string(),
  additions: z.number(),
  deletions: z.number(),
  files: z.number(),
  mergeable: z.boolean(),
  reviewers: z.array(ReviewerSchema),
  checks: z.array(CheckSchema),
});
export type PullFacts = z.infer<typeof PullFactsSchema>;

export const MergeStyleSchema = z.enum([
  "merge",
  "rebase",
  "rebase-merge",
  "squash",
  "fast-forward-only",
]);
export type MergeStyle = z.infer<typeof MergeStyleSchema>;

export const RepoFactsSchema = z.object({
  labels: z.array(LabelSchema),
  people: z.array(UserSchema),
  reviewers: z.array(UserSchema),
  mergeStyles: z.array(MergeStyleSchema),
  defaultStyle: MergeStyleSchema,
  deleteBranch: z.boolean(),
  canWrite: z.boolean(),
});
export type RepoFacts = z.infer<typeof RepoFactsSchema>;

export const RemarkSchema = z.object({
  key: z.string(),
  author: UserSchema,
  at: z.number(),
  body: z.string(),
  verdict: VerdictSchema.nullable(),
  place: z.string().nullable(),
});
export type Remark = z.infer<typeof RemarkSchema>;

export const TaskDetailSchema = z.object({
  task: TaskSchema,
  createdAt: z.number(),
  body: z.string(),
  bodyTruncated: z.boolean().default(false),
  milestone: z.string().nullable(),
  pull: PullFactsSchema.nullable(),
  thread: z.array(RemarkSchema),
  hidden: z.number(),
});
export type TaskDetail = z.infer<typeof TaskDetailSchema>;

export const BoardSchema = z.object({
  id: z.number(),
  title: z.string(),
  open: z.number(),
  closed: z.number(),
});
export type Board = z.infer<typeof BoardSchema>;

export const ColumnSchema = z.object({
  id: z.number(),
  title: z.string(),
  color: z.string(),
  items: z.array(TaskSchema),
});
export type Column = z.infer<typeof ColumnSchema>;

export const TargetSchema = z.object({
  repo: z.string(),
  number: z.number(),
});
export type Target = z.infer<typeof TargetSchema>;

export const ReviewEventSchema = z.enum(["APPROVED", "REQUEST_CHANGES", "COMMENT"]);
export type ReviewEvent = z.infer<typeof ReviewEventSchema>;

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export function resultSchema<Schema extends z.ZodType>(value: Schema) {
  return z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), value }),
    z.object({ ok: z.literal(false), error: z.string() }),
  ]);
}

const emptyInput = z.object({});

export const accountRpc = defineRpc({
  name: "gitea.account",
  input: emptyInput,
  output: resultSchema(AccountStatusSchema),
});

export const detectRepoRpc = defineRpc({
  name: "gitea.detect_repo",
  permissions: ["workspace.read"],
  input: z.object({ cwd: z.string() }),
  output: resultSchema(
    z
      .object({
        repo: z.string(),
        loginName: z.string().nullable(),
      })
      .nullable(),
  ),
});

export const reposRpc = defineRpc({
  name: "gitea.repos",
  input: emptyInput,
  output: resultSchema(z.array(z.string())),
});

export const tasksRpc = defineRpc({
  name: "gitea.tasks",
  input: z.object({ filters: FiltersSchema, page: z.number().int().min(1) }),
  output: resultSchema(TaskPageSchema),
});

export const taskRpc = defineRpc({
  name: "gitea.task",
  input: TargetSchema.extend({ kind: KindSchema }),
  output: resultSchema(TaskDetailSchema),
});

export const pullFactsRpc = defineRpc({
  name: "gitea.pull_facts",
  input: TargetSchema,
  output: resultSchema(PullFactsSchema),
});

export const pullByBranchRpc = defineRpc({
  name: "gitea.pull_by_branch",
  permissions: ["workspace.read"],
  input: z.object({
    cwd: z.string(),
    branch: z.string().nullable().optional(),
    fresh: z.boolean().optional(),
  }),
  output: resultSchema(TaskSchema.nullable()),
});

export const repoFactsRpc = defineRpc({
  name: "gitea.repo_facts",
  input: z.object({ repo: z.string() }),
  output: resultSchema(RepoFactsSchema),
});

export const avatarRpc = defineRpc({
  name: "gitea.avatar",
  input: z.object({ url: z.string() }),
  output: resultSchema(z.string().nullable()),
});

export const boardsRpc = defineRpc({
  name: "gitea.boards",
  input: z.object({ repo: z.string() }),
  output: resultSchema(z.array(BoardSchema)),
});

export const boardRpc = defineRpc({
  name: "gitea.board",
  input: z.object({ repo: z.string(), id: z.number().int().min(1) }),
  output: resultSchema(z.array(ColumnSchema)),
});

export const createIssueRpc = defineRpc({
  name: "gitea.create_issue",
  input: z.object({
    repo: z.string(),
    title: z.string(),
    body: z.string(),
    labels: z.array(z.number()),
    assignees: z.array(z.string()),
  }),
  output: resultSchema(TargetSchema),
});

export const commentRpc = defineRpc({
  name: "gitea.comment",
  input: TargetSchema.extend({ body: z.string() }),
  output: resultSchema(z.null()),
});

export const setStateRpc = defineRpc({
  name: "gitea.set_state",
  input: TargetSchema.extend({
    kind: KindSchema,
    state: z.enum(["open", "closed"]),
  }),
  output: resultSchema(z.null()),
});

export const updateTaskRpc = defineRpc({
  name: "gitea.update_task",
  input: TargetSchema.extend({
    kind: KindSchema,
    title: z.string().optional(),
    body: z.string().optional(),
  }),
  output: resultSchema(z.null()),
});

export const setLabelsRpc = defineRpc({
  name: "gitea.set_labels",
  input: TargetSchema.extend({ labels: z.array(z.number()) }),
  output: resultSchema(z.null()),
});

export const setAssigneesRpc = defineRpc({
  name: "gitea.set_assignees",
  input: TargetSchema.extend({ assignees: z.array(z.string()) }),
  output: resultSchema(z.null()),
});

export const setReviewersRpc = defineRpc({
  name: "gitea.set_reviewers",
  input: TargetSchema.extend({
    add: z.array(z.string()),
    remove: z.array(z.string()),
  }),
  output: resultSchema(z.null()),
});

export const reviewRpc = defineRpc({
  name: "gitea.review",
  input: TargetSchema.extend({
    event: ReviewEventSchema,
    body: z.string(),
    sha: z.string(),
  }),
  output: resultSchema(z.null()),
});

export const mergeRpc = defineRpc({
  name: "gitea.merge",
  input: TargetSchema.extend({
    style: MergeStyleSchema,
    sha: z.string(),
    deleteBranch: z.boolean(),
    whenChecksSucceed: z.boolean(),
  }),
  output: resultSchema(z.null()),
});

export const AttachmentItemSchema = z.object({
  id: z.string(),
  identifier: z.string(),
  title: z.string(),
  subtitle: z.string().optional(),
  url: z.url(),
  text: z.string(),
  resourceType: z.string(),
});

export const searchAttachmentRpc = defineRpc({
  name: "gitea.search_attachment",
  permissions: ["workspace.read"],
  input: z.object({ query: z.string() }),
  output: z.object({
    items: z.array(AttachmentItemSchema),
  }),
});

export const giteaAttachmentSource = defineAttachmentSource({
  id: "gitea-items",
  title: "Gitea PR / Issue",
  icon: "GitPullRequest",
  pickerTitle: "附加 Gitea PR / Issue",
  searchPlaceholder: "搜索 PR 或 Issue 标题…",
  search: searchAttachmentRpc,
});

export const giteaHostSettings = defineSettings({
  id: "host-settings",
  scope: "host",
  version: 2,
  schema: z.object({
    defaultRepo: z.string().default(""),
    selectedLogin: z.string().default(""),
  }),
  migrate: (values) => {
    const v = (values && typeof values === "object" ? values : {}) as Record<string, unknown>;
    return {
      defaultRepo: typeof v.defaultRepo === "string" ? v.defaultRepo : "",
      selectedLogin: typeof v.selectedLogin === "string" ? v.selectedLogin : "",
    };
  },
});

export const giteaViewSettings = defineSettings({
  id: "view-preferences",
  scope: "device",
  version: 1,
  schema: z.object({
    page: z.enum(["pulls", "issues", "projects"]).default("pulls"),
    repo: z.string().nullable().default(null),
    pullQuery: z.string().default("is:pr is:open"),
    issueQuery: z.string().default("is:issue is:open"),
    boardId: z.number().nullable().default(null),
    lastHostId: z.string().nullable().default(null),
    lastTargetKey: z.string().nullable().default(null),
    lastProvider: z.string().nullable().default(null),
  }),
});
