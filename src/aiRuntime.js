import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { OpenAICompatibleClient } from "./aiClient.js";

const MODEL_TOOL_NAMES = new Set([
  "list_assignments",
  "debug_page",
  "upload_assignment_file"
]);

export class AiRuntime {
  constructor({ config, toolRegistry }) {
    this.client = new OpenAICompatibleClient(config.ai);
    this.toolRegistry = toolRegistry;
    this.messages = [
      {
        role: "system",
        content: [
          "You are the BUPT uCloud Assignment Agent.",
          "Use tools for platform facts and actions. Never guess course names, deadlines, assignment IDs, or submission state.",
          "Course names must come from deterministic uCloud tool results.",
          "When the user asks for one course, call list_assignments with the course filter instead of listing every course.",
          "You may upload a user-provided file, but you must not decide final submission.",
          "After upload_assignment_file, the local program will ask the user for terminal confirmation before submitting.",
          "Answer in concise Chinese unless the user asks otherwise."
        ].join("\n")
      }
    ];
  }

  async run(userRequest) {
    return this.runTurn(userRequest);
  }

  async runTurn(userRequest) {
    this.messages.push({ role: "user", content: userRequest });

    for (let step = 0; step < 8; step += 1) {
      const assistantMessage = await this.client.chat({
        messages: this.messages,
        tools: this.#modelTools()
      });
      this.messages.push(assistantMessage);

      const toolCalls = assistantMessage.tool_calls ?? [];
      if (!toolCalls.length) {
        console.log(assistantMessage.content ?? "");
        return;
      }

      for (const toolCall of toolCalls) {
        const name = toolCall.function?.name;
        const args = parseToolArgs(toolCall.function?.arguments);
        if (!MODEL_TOOL_NAMES.has(name)) {
          throw new Error(`AI attempted to call a blocked tool: ${name}`);
        }

        console.log(`\n[tool] ${name}`);
        const result = await this.toolRegistry.call(name, args);
        await this.#afterToolCall(name, args, result);

        this.messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: JSON.stringify(summarizeToolResult(result))
        });
      }
    }

    throw new Error("AI agent exceeded the maximum tool-call loop count.");
  }

  #modelTools() {
    return this.toolRegistry
      .list()
      .filter((tool) => MODEL_TOOL_NAMES.has(tool.name))
      .map((tool) => ({
        type: "function",
        function: {
          name: tool.name,
          description: `${tool.description} Safety: ${tool.safety}`,
          parameters: tool.parameters
        }
      }));
  }

  async #afterToolCall(name, args, result) {
    if (name === "list_assignments") {
      return;
    }

    if (name === "debug_page") {
      console.log(`Debug text: ${result.debugPath}`);
      console.log(`Screenshot: ${result.screenshotPath}`);
      return;
    }

    if (name === "upload_assignment_file") {
      console.log("\nReady to submit:");
      console.log(`Assignment: ${args.assignment}`);
      if (args.course) console.log(`Course: ${args.course}`);
      console.log(`Matched text: ${result.matched.text}`);
      console.log(`File: ${result.filePath}`);
      console.log("\nType yes to click the final submit button. Anything else will stop before submission.");

      const answer = await ask("> ");
      if (answer.trim().toLowerCase() !== "yes") {
        console.log("Stopped before final submission.");
        result.submitted = false;
        return;
      }

      result.submittedResult = await this.toolRegistry.call("submit_assignment", { confirmed: true });
      result.submitted = true;
      console.log("Submission clicked. Check the screenshot directory for proof.");
    }
  }
}

function parseToolArgs(rawArgs) {
  if (!rawArgs) return {};
  try {
    return JSON.parse(rawArgs);
  } catch {
    throw new Error(`AI returned invalid tool arguments JSON: ${rawArgs}`);
  }
}

function summarizeToolResult(result) {
  if (result?.assignments) {
    return {
      filters: result.filters ?? {},
      assignments: result.assignments.map((assignment) => ({
        title: assignment.title,
        course: assignment.course,
        teachers: assignment.teachers,
        dueDateText: assignment.dueDateText,
        chapterName: assignment.chapterName,
        activityId: assignment.activityId
      }))
    };
  }

  return result;
}

async function ask(question) {
  const rl = readline.createInterface({ input, output });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}
