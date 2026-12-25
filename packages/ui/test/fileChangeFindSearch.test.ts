import assert from "node:assert/strict";
import test from "node:test";
import { getFileChangeFindState } from "../src/GitPane/fileChangeFindSearch.js";

test("文件变更查找按文件匹配数定位当前命中，并复用未变化内容的缓存", () => {
  const targets = [
    { path: "a.ts", content: "one two one" },
    { path: "b.ts", content: "nothing" },
    { path: "c.ts", content: "ONE one" },
  ];

  const first = getFileChangeFindState(targets, "one", 0);
  assert.equal(first.total, 4);
  assert.deepEqual(first.activeMatch, { path: "a.ts", globalIndex: 0, matchIndexInFile: 0 });

  const third = getFileChangeFindState(targets, "one", 2);
  assert.equal(third.currentIndex, 2);
  assert.deepEqual(third.activeMatch, { path: "c.ts", globalIndex: 2, matchIndexInFile: 0 });

  const fourth = getFileChangeFindState(targets, "one", 3);
  assert.deepEqual(fourth.activeMatch, { path: "c.ts", globalIndex: 3, matchIndexInFile: 1 });

  const outOfRange = getFileChangeFindState(targets, "one", 99);
  assert.equal(outOfRange.currentIndex, 0);
  assert.deepEqual(outOfRange.activeMatch, {
    path: "a.ts",
    globalIndex: 0,
    matchIndexInFile: 0,
  });

  const updatedTargets = [targets[0]!, targets[1]!, { path: "c.ts", content: "one one one" }];
  const updated = getFileChangeFindState(updatedTargets, "one", 4);
  assert.equal(updated.total, 5);
  assert.deepEqual(updated.activeMatch, { path: "c.ts", globalIndex: 4, matchIndexInFile: 2 });

  const empty = getFileChangeFindState(targets, "   ", 0);
  assert.equal(empty.total, 0);
  assert.equal(empty.currentIndex, -1);
  assert.equal(empty.activeMatch, null);
});
