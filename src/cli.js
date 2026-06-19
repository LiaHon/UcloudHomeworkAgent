#!/usr/bin/env node
import { loadConfig, loadSelectors } from "./config.js";
import { AssignmentAgent } from "./agent.js";
import { UcloudTools } from "./tools/ucloudTools.js";

const command = process.argv[2] ?? "help";
const args = parseArgs(process.argv.slice(3));

const config = loadConfig();
const selectors = loadSelectors(config.selectorsFile);
const ucloudTools = new UcloudTools(config, selectors);
const agent = new AssignmentAgent(ucloudTools);

try {
  if (command === "login") {
    await agent.login();
  } else if (command === "list") {
    await agent.listAssignments({ course: args.course });
  } else if (command === "debug") {
    await agent.debugPage();
  } else if (command === "upload") {
    await agent.uploadAndMaybeSubmit({
      course: args.course,
      assignment: required(args.assignment, "--assignment"),
      file: required(args.file, "--file")
    });
  } else if (command === "tools") {
    console.log(JSON.stringify(agent.listTools(), null, 2));
  } else {
    printHelp();
  }
} finally {
  await ucloudTools.close();
}

function parseArgs(rawArgs) {
  const parsed = {};
  for (let i = 0; i < rawArgs.length; i += 1) {
    const item = rawArgs[i];
    if (!item.startsWith("--")) continue;
    const key = item.slice(2);
    const value = rawArgs[i + 1] && !rawArgs[i + 1].startsWith("--") ? rawArgs[++i] : "true";
    parsed[key] = value;
  }
  return parsed;
}

function required(value, flag) {
  if (!value) {
    throw new Error(`Missing required argument: ${flag}`);
  }
  return value;
}

function printHelp() {
  console.log(`
BUPT uCloud Assignment Agent

Commands:
  npm run login
  npm run list
  npm run list -- --course "操作系统原理"
  npm run debug
  npm run upload -- --assignment "Experiment 2" --file "/absolute/path/file.pdf"
  npm run upload -- --course "软件工程" --assignment "Experiment 2" --file "/absolute/path/file.pdf"
  node src/cli.js tools
`);
}
