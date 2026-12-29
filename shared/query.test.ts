import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTargetRef, sanitizeBranchName } from "./helpers.ts";
import { blank, formatQuery, pageNumbers, parseQuery } from "./query.ts";

test("reads a query and writes the same one back", () => {
  const query =
    'is:pr is:open draft:false author:@me review-requested:@me label:"needs work" label:bug repo:a/b crash on save';
  const filters = parseQuery(query, "pulls");
  assert.deepEqual(filters, {
    ...blank("pulls"),
    state: "open",
    draft: false,
    author: "@me",
    reviewer: "@me",
    labels: ["needs work", "bug"],
    repo: "a/b",
    text: "crash on save",
  });
  assert.equal(formatQuery(filters), query);
});

test("searches for words it does not know, addresses included", () => {
  assert.equal(
    parseQuery("is:pr foo:bar https://e.test/x", "pulls").text,
    "foo:bar https://e.test/x",
  );
  assert.equal(parseQuery("is:pr", "issues").kind, "issues");
});

test("offers the first, last and nearby pages", () => {
  assert.deepEqual(pageNumbers(5, 9), [1, null, 4, 5, 6, null, 9]);
  assert.deepEqual(pageNumbers(1, 1), [1]);
});

test("parses owner/repo#number target references", () => {
  assert.deepEqual(parseTargetRef("acme/web#42"), { repo: "acme/web", number: 42 });
  assert.equal(parseTargetRef("../web#1"), null);
  assert.equal(parseTargetRef("acme/web#0"), null);
  assert.equal(parseTargetRef("just keywords"), null);
});

test("sanitizes branch names from task titles", () => {
  assert.equal(sanitizeBranchName("pulls", 7, "PR 7: ../Fix Bug!"), "pr-7-pr-7-fix-bug");
  assert.equal(sanitizeBranchName("issues", 12, "中文标题"), "issue-12");
});
