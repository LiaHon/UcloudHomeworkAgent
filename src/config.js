import fs from "node:fs";
import path from "node:path";

const DEFAULTS = {
  UCLOUD_URL: "https://ucloud.bupt.edu.cn/#/",
  HEADLESS: "false",
  STORAGE_STATE: ".auth/ucloud-state.json",
  SCREENSHOT_DIR: "reports/screenshots",
  SELECTORS_FILE: "config/selectors.json",
  AI_API_KEY: "",
  AI_MODEL: "gpt-4.1-mini",
  AI_API_BASE_URL: "https://api.openai.com/v1",
  AI_CHAT_COMPLETIONS_PATH: "/chat/completions",
  AI_AUTH_HEADER: "Authorization",
  AI_AUTH_SCHEME: "Bearer",
  AI_EXTRA_HEADERS: "{}"
};

export function loadConfig(cwd = process.cwd()) {
  const env = { ...DEFAULTS, ...readDotEnv(path.join(cwd, ".env")), ...process.env };
  return {
    ucloudUrl: env.UCLOUD_URL,
    headless: parseBoolean(env.HEADLESS),
    storageState: path.resolve(cwd, env.STORAGE_STATE),
    screenshotDir: path.resolve(cwd, env.SCREENSHOT_DIR),
    selectorsFile: path.resolve(cwd, env.SELECTORS_FILE),
    ai: {
      apiKey: env.AI_API_KEY,
      model: env.AI_MODEL,
      baseUrl: env.AI_API_BASE_URL,
      chatCompletionsPath: env.AI_CHAT_COMPLETIONS_PATH,
      authHeader: env.AI_AUTH_HEADER,
      authScheme: env.AI_AUTH_SCHEME,
      extraHeaders: parseJsonObject(env.AI_EXTRA_HEADERS)
    }
  };
}

export function loadSelectors(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};

  const result = {};
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const index = trimmed.indexOf("=");
    if (index === -1) continue;

    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
    result[key] = value;
  }
  return result;
}

function parseBoolean(value) {
  return ["1", "true", "yes", "y"].includes(String(value).toLowerCase());
}

function parseJsonObject(value) {
  try {
    const parsed = JSON.parse(value || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
