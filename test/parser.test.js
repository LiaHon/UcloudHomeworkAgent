import test from "node:test";
import assert from "node:assert/strict";
import { parseAssignmentsFromTextBlocks } from "../src/assignmentParser.js";
import { buildEndpoint } from "../src/aiClient.js";
import { extractBackendAssignments, mergeAssignmentsWithBackend } from "../src/backendMetadata.js";
import { filterAssignmentsByCourse } from "../src/assignmentFilters.js";
import { ToolRegistry } from "../src/toolRegistry.js";

test("parses and sorts assignments by due date", () => {
  const assignments = parseAssignmentsFromTextBlocks([
    "作业：Final Report 截止时间：2026-06-20 23:59 状态：未提交",
    "作业：Experiment 2 截止：2026/06/19 20:00 状态：待提交"
  ]);

  assert.equal(assignments.length, 2);
  assert.equal(assignments[0].title, "Experiment 2");
  assert.equal(assignments[1].title, "Final Report");
});

test("extracts clean todo assignments from noisy uCloud home text", () => {
  const assignments = parseAssignmentsFromTextBlocks([
    "李宏博 学生 学生号2024211382 去绑定邮箱 11 [6 待办 本学期课程 1/4 毛泽东思想和中国特色社会主义理论体系概论（实践环节） 宋林泽 马克思主义学院 乒乓球 杜旭 体育部 待办 自己动手做操作系统 2026-07-01 23:59截止 第十三章课后作业 2026-06-22 23:59截止 实验二 2026-06-20 23:59截止 课程知识点小组调研及课堂展示 2026-06-20 23:59截止 第七次实验（实验五数据库恢复） 2026-06-19 23:59截止 第七次实验（实验六数据库安全） 2026-06-19 23:59截止 访问历史 暂无更多数据]",
    "克隆 [取 消 克 隆 克隆作业取 消 克 隆]"
  ]);

  assert.deepEqual(assignments.map((assignment) => assignment.title), [
    "第七次实验（实验五数据库恢复）",
    "第七次实验（实验六数据库安全）",
    "实验二",
    "课程知识点小组调研及课堂展示",
    "第十三章课后作业",
    "自己动手做操作系统"
  ]);
});

test("tool registry validates required arguments", async () => {
  const registry = new ToolRegistry();
  registry.register({
    name: "demo",
    parameters: { required: ["file"] },
    handler: async (args) => args.file
  });

  await assert.rejects(() => registry.call("demo", {}), /requires argument: file/);
  assert.equal(await registry.call("demo", { file: "a.pdf" }), "a.pdf");
});

test("builds configurable AI chat completions endpoint", () => {
  assert.equal(
    buildEndpoint({
      baseUrl: "https://provider.example/api/v1",
      chatCompletionsPath: "/chat/completions"
    }),
    "https://provider.example/api/v1/chat/completions"
  );
});

test("merges course names from backend metadata", () => {
  const assignments = [
    {
      title: "实验二",
      dueDateText: "2026-06-20 23:59",
      course: null
    }
  ];
  const merged = mergeAssignmentsWithBackend(assignments, [
    {
      url: "https://example.test/api/todo",
      json: {
        data: [
          {
            homeworkName: "实验二",
            deadline: "2026-06-20 23:59:00",
            courseName: "软件产品综合研发实践（阶段一）"
          }
        ]
      }
    }
  ]);

  assert.equal(merged[0].course, "软件产品综合研发实践（阶段一）");
});

test("prefers structured undone backend assignments", () => {
  const assignments = extractBackendAssignments([
    {
      url: "https://example.test/ykt-site/site/student/undone",
      json: {
        data: {
          undoneList: [
            {
              activityName: "课程知识点小组调研及课堂展示",
              activityId: "2036265535098466305",
              endTime: "2026-06-20 23:59:59",
              siteName: ""
            }
          ]
        }
      }
    }
  ]);

  assert.equal(assignments.length, 1);
  assert.equal(assignments[0].title, "课程知识点小组调研及课堂展示");
  assert.equal(assignments[0].dueDateText, "2026-06-20 23:59");
});

test("filters assignments by resolved course name", () => {
  const assignments = [
    { title: "实验二", course: "软件产品综合研发实践（阶段一）" },
    { title: "第十三章课后作业", course: "操作系统原理" }
  ];

  assert.deepEqual(
    filterAssignmentsByCourse(assignments, "操作系统").map((assignment) => assignment.title),
    ["第十三章课后作业"]
  );
});
