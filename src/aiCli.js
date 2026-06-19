#!/usr/bin/env node
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { loadConfig, loadSelectors } from "./config.js";
import { AiRuntime } from "./aiRuntime.js";
import { createAssignmentToolRegistry } from "./toolRegistry.js";
import { UcloudTools } from "./tools/ucloudTools.js";

const userRequest = process.argv.slice(2).join(" ").trim();
const config = loadConfig();
const selectors = loadSelectors(config.selectorsFile);
const ucloudTools = new UcloudTools(config, selectors);
const tools = createAssignmentToolRegistry(ucloudTools);
const runtime = new AiRuntime({ config, toolRegistry: tools });

try {
  if (userRequest) {
    await runtime.runTurn(userRequest);
  } else {
    await runInteractive(runtime);
  }
} finally {
  await ucloudTools.close();
}

async function runInteractive(runtime) {
  console.log(`
BUPT uCloud AI Agent

输入自然语言指令开始对话。输入 exit / quit / 退出 结束。
例：
  列出当前待提交作业，按截止时间排序
  只显示操作系统原理这门课的作业
  把 /absolute/path/report.pdf 上传到实验二，提交前让我确认
`);

  const rl = readline.createInterface({ input, output });
  try {
    while (true) {
      const text = (await rl.question("ucloud-agent> ")).trim();
      if (!text) continue;
      if (["exit", "quit", "退出"].includes(text.toLowerCase())) {
        console.log("Bye.");
        return;
      }

      try {
        await runtime.runTurn(text);
      } catch (error) {
        console.error(`Error: ${error.message}`);
      }
    }
  } finally {
    rl.close();
  }
}
