import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { createAssignmentToolRegistry } from "./toolRegistry.js";

export class AssignmentAgent {
  constructor(ucloudTools) {
    this.tools = createAssignmentToolRegistry(ucloudTools);
  }

  async login() {
    return this.tools.call("login");
  }

  async listAssignments({ course } = {}) {
    const result = await this.tools.call("list_assignments", { course });
    printAssignments(result.assignments);
    if (!result.assignments.length && result.debugPath) {
      console.log(`Debug page text saved to: ${result.debugPath}`);
    }
    return result;
  }

  async debugPage() {
    const result = await this.tools.call("debug_page");
    console.log(`Debug text: ${result.debugPath}`);
    console.log(`Screenshot: ${result.screenshotPath}`);
    console.log(`URL: ${result.url}`);
    return result;
  }

  async uploadAndMaybeSubmit({ course, assignment, file }) {
    const upload = await this.tools.call("upload_assignment_file", { course, assignment, file });

    console.log("\nReady to submit:");
    console.log(`Assignment: ${assignment}`);
    if (course) console.log(`Course: ${course}`);
    console.log(`Matched text: ${upload.matched.text}`);
    console.log(`File: ${upload.filePath}`);
    console.log("\nType yes to click the final submit button. Anything else will stop before submission.");

    const answer = await ask("> ");
    if (answer.trim().toLowerCase() !== "yes") {
      console.log("Stopped before final submission.");
      return { uploaded: true, submitted: false, upload };
    }

    const submitted = await this.tools.call("submit_assignment", { confirmed: true });
    console.log("Submission clicked. Check the screenshot directory for proof.");
    return { uploaded: true, submitted: true, upload, submittedResult: submitted };
  }

  listTools() {
    return this.tools.list();
  }
}

export function printAssignments(assignments) {
  if (!assignments.length) {
    console.log("No assignments matched the current request.");
    return;
  }

  console.log("\nAssignments sorted by due date:\n");
  assignments.forEach((assignment, index) => {
    const due = assignment.dueDateText || "unknown due date";
    console.log(`${index + 1}. ${assignment.title}`);
    if (assignment.course) {
      console.log(`   Course: ${assignment.course}`);
    }
    if (assignment.teachers) {
      console.log(`   Teachers: ${assignment.teachers}`);
    }
    console.log(`   Due: ${due}`);
    if (assignment.chapterName) {
      console.log(`   Chapter: ${assignment.chapterName}`);
    }
    if (assignment.status && !["unknown", "pending"].includes(assignment.status)) {
      console.log(`   Status: ${assignment.status}`);
    }
  });
}

async function ask(question) {
  const rl = readline.createInterface({ input, output });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}
