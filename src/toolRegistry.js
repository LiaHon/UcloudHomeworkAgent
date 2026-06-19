export class ToolRegistry {
  #tools = new Map();

  register(tool) {
    if (!tool?.name || typeof tool.handler !== "function") {
      throw new Error("Tool must include name and handler");
    }
    this.#tools.set(tool.name, tool);
  }

  list() {
    return [...this.#tools.values()].map(({ name, description, parameters, safety }) => ({
      name,
      description,
      parameters,
      safety
    }));
  }

  async call(name, args = {}, context = {}) {
    const tool = this.#tools.get(name);
    if (!tool) {
      throw new Error(`Unknown tool: ${name}`);
    }
    validateRequiredArgs(tool, args);
    return tool.handler(args, context);
  }
}

export function createAssignmentToolRegistry(ucloudTools) {
  const registry = new ToolRegistry();

  registry.register({
    name: "login",
    description: "Open BUPT uCloud, click the cloud mail entry, and save a manually authenticated browser session.",
    safety: "User completes password, captcha, or MFA manually. Credentials are not collected.",
    parameters: {
      type: "object",
      properties: {},
      required: []
    },
    handler: () => ucloudTools.login()
  });

  registry.register({
    name: "list_assignments",
    description: "Read current pending assignment cards from uCloud, optionally filter by course name, and sort them by due date.",
    safety: "Read-only browser operation.",
    parameters: {
      type: "object",
      properties: {
        course: {
          type: "string",
          description: "Optional course name filter. The course field itself must come from deterministic uCloud data."
        }
      },
      required: []
    },
    handler: (args) => ucloudTools.listAssignments(args)
  });

  registry.register({
    name: "debug_page",
    description: "Save visible page text, frame text samples, and a screenshot for selector debugging.",
    safety: "Read-only browser operation. Debug text may contain private course data and is ignored by Git.",
    parameters: {
      type: "object",
      properties: {},
      required: []
    },
    handler: () => ucloudTools.debugPage()
  });

  registry.register({
    name: "upload_assignment_file",
    description: "Open a matching assignment and upload a local file without final submission.",
    safety: "Uploads a file but does not click the final submit button.",
    parameters: {
      type: "object",
      properties: {
        course: { type: "string" },
        assignment: { type: "string" },
        file: { type: "string" }
      },
      required: ["assignment", "file"]
    },
    handler: (args) => ucloudTools.uploadAssignmentFile(args)
  });

  registry.register({
    name: "submit_assignment",
    description: "Click the final submit button after explicit terminal confirmation.",
    safety: "Requires the caller to pass confirmed=true after showing the final summary to the user.",
    parameters: {
      type: "object",
      properties: {
        confirmed: { type: "boolean" }
      },
      required: ["confirmed"]
    },
    handler: (args) => ucloudTools.submitAssignment(args)
  });

  return registry;
}

function validateRequiredArgs(tool, args) {
  for (const key of tool.parameters?.required ?? []) {
    if (args[key] === undefined || args[key] === "") {
      throw new Error(`Tool ${tool.name} requires argument: ${key}`);
    }
  }
}
