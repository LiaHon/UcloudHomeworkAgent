import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { chromium } from "playwright";
import { extractBackendAssignments, mergeAssignmentsWithBackend } from "../backendMetadata.js";
import { parseAssignmentsFromTextBlocks } from "../assignmentParser.js";
import { filterAssignmentsByCourse } from "../assignmentFilters.js";

export class UcloudTools {
  constructor(config, selectors) {
    this.config = config;
    this.selectors = selectors;
    this.browser = null;
    this.context = null;
    this.page = null;
    this.currentUpload = null;
    this.jsonResponses = [];
  }

  async login() {
    await this.#openBrowser({ useStorageState: false });
    await this.#openUcloudHome();

    console.log("\nPlease complete login in the opened browser.");
    console.log("Do not enter your password in this terminal.");
    await ask("After the uCloud home page is fully logged in, press Enter here to save the session.");

    await fs.promises.mkdir(path.dirname(this.config.storageState), { recursive: true });
    await this.context.storageState({ path: this.config.storageState });
    await this.#screenshot("login-session-saved");
    await this.close();

    return { storageState: this.config.storageState };
  }

  async listAssignments({ course } = {}) {
    await this.#openBrowser({ useStorageState: true });
    await this.#openUcloudHome();
    await this.#waitForDynamicContent();

    const { assignments, debugPath } = await this.#readCurrentAssignments({ course });
    await this.#screenshot("assignments-list");

    return {
      assignments,
      filters: course ? { course } : {},
      debugPath,
      screenshotDir: this.config.screenshotDir
    };
  }

  async #readCurrentAssignments({ course } = {}) {
    const blocks = await this.#collectAssignmentTextBlocks();
    const backendAssignments = extractBackendAssignments(this.jsonResponses);
    const parsedAssignments = backendAssignments.length
      ? backendAssignments
      : parseAssignmentsFromTextBlocks(blocks);
    const assignments = await this.#enrichAssignments(
      mergeAssignmentsWithBackend(parsedAssignments, this.jsonResponses)
    );
    const filteredAssignments = filterAssignmentsByCourse(assignments, course);
    const debugPath = assignments.length || filteredAssignments.length
      ? null
      : await this.#writeDebugPage("no-assignments");

    return { assignments: filteredAssignments, debugPath };
  }

  async #enrichAssignments(assignments) {
    const courseMap = await this.#resolveAssignmentCourses(assignments);
    const withDetails = await Promise.all(assignments.map((assignment) => this.#enrichAssignmentDetail(assignment)));
    return withDetails.map((assignment) => ({
      ...assignment,
      ...courseMap.get(assignment.activityId)
    }));
  }

  async #resolveAssignmentCourses(assignments) {
    const ids = new Set(assignments.map((assignment) => assignment.activityId).filter(Boolean));
    const result = new Map();
    if (!ids.size) return result;

    const userId = await this.#userId();
    if (!userId) return result;

    const headers = await this.#apiHeaders();
    const coursesResponse = await this.context.request
      .get(
        `https://apiucloud.bupt.edu.cn/ykt-site/site/list/student/current?size=999999&current=1&userId=${userId}&siteRoleCode=2`,
        { headers, timeout: 15000 }
      )
      .catch(() => null);

    if (!coursesResponse?.ok()) return result;

    const coursesJson = await coursesResponse.json().catch(() => null);
    const courses = (coursesJson?.data?.records ?? []).map((course) => ({
      id: course.id,
      course: course.siteName,
      teachers: Array.isArray(course.teachers)
        ? course.teachers.map((teacher) => teacher.name).filter(Boolean).join(", ")
        : ""
    }));

    for (let index = 0; index < courses.length && result.size < ids.size; index += 5) {
      const batch = courses.slice(index, index + 5);
      const taskLists = await Promise.all(batch.map((course) => this.#tasksForCourse(course.id, headers)));

      for (let batchIndex = 0; batchIndex < batch.length; batchIndex += 1) {
        for (const task of taskLists[batchIndex]) {
          if (!ids.has(task.id)) continue;
          result.set(task.id, {
            course: batch[batchIndex].course,
            teachers: batch[batchIndex].teachers,
            siteId: batch[batchIndex].id,
            assignmentType: task.assignmentType ?? null,
            evaluationStatus: task.evaluationStatus ?? null,
            studentGroupId: task.studentGroupId ?? null,
            isOpenEvaluation: task.isOpenEvaluation ?? null
          });
          if (result.size === ids.size) return result;
        }
      }
    }

    return result;
  }

  async #tasksForCourse(siteId, headers) {
    const response = await this.context.request
      .post("https://apiucloud.bupt.edu.cn/ykt-site/work/student/list", {
        headers: {
          ...headers,
          "content-type": "application/json;charset=UTF-8"
        },
        data: {
          siteId,
          current: 1,
          size: 9999
        },
        timeout: 15000
      })
      .catch(() => null);

    if (!response?.ok()) return [];
    const json = await response.json().catch(() => null);
    return json?.data?.records ?? [];
  }

  async #enrichAssignmentDetail(assignment) {
    if (!assignment.activityId) return assignment;

    const response = await this.context.request
      .get(`https://apiucloud.bupt.edu.cn/ykt-site/work/detail?assignmentId=${assignment.activityId}`, {
        headers: await this.#apiHeaders(),
        timeout: 10000
      })
      .catch(() => null);

    if (!response?.ok()) return assignment;

    const json = await response.json().catch(() => null);
    const data = json?.data;
    if (!data) return assignment;

    return {
      ...assignment,
      title: data.assignmentTitle || assignment.title,
      dueDateText: data.assignmentEndTime ? data.assignmentEndTime.slice(0, 16) : assignment.dueDateText,
      dueAt: data.assignmentEndTime ? new Date(data.assignmentEndTime).toISOString() : assignment.dueAt,
      className: data.className || assignment.className || null,
      chapterName: data.chapterName || assignment.chapterName || null,
      assignmentContent: data.assignmentContent || null,
      fullMark: data.fullMark ?? null
    };
  }

  async #apiHeaders() {
    const cookies = await this.context.cookies();
    const getCookie = (name) => cookies.find((cookie) => cookie.name === name || cookie.name === `iClass-${name}`)?.value;
    return {
      authorization: "Basic cG9ydGFsOnBvcnRhbF9zZWNyZXQ=",
      "Tenant-Id": "000000",
      "blade-auth": getCookie("token") ?? "",
      identity: getCookie("identity") ?? ""
    };
  }

  async #userId() {
    const cookies = await this.context.cookies();
    return cookies.find((cookie) => cookie.name === "iClass-uuid")?.value
      ?? null;
  }

  async debugPage() {
    await this.#openBrowser({ useStorageState: true });
    await this.#openUcloudHome();
    await this.#waitForDynamicContent();
    const debugPath = await this.#writeDebugPage("manual");
    const screenshotPath = await this.#screenshot("debug-page");
    return { debugPath, screenshotPath, url: this.page.url() };
  }

  async uploadAssignmentFile({ course, assignment, file }) {
    const filePath = path.resolve(file);
    if (!fs.existsSync(filePath)) {
      throw new Error(`File does not exist: ${filePath}`);
    }

    await this.#openBrowser({ useStorageState: true });
    await this.#openUcloudHome();
    await this.#waitForDynamicContent();

    const matched = await this.#resolveUploadTarget({ course, assignment });
    await this.#openAssignmentDetail(matched);
    await this.#uploadFile(filePath);
    await this.#screenshot("assignment-uploaded");

    this.currentUpload = { course, assignment, filePath, matched };
    return {
      matched,
      filePath,
      message: "File uploaded. Final submission has not been clicked yet."
    };
  }

  async #resolveUploadTarget({ course, assignment }) {
    const { assignments } = await this.#readCurrentAssignments({ course });
    const normalizedQuery = normalizeComparable(assignment);
    const exactMatches = assignments.filter((item) => normalizeComparable(item.title) === normalizedQuery);
    const matches = exactMatches.length
      ? exactMatches
      : assignments.filter((item) => normalizeComparable(item.title).includes(normalizedQuery));

    if (!matches.length) {
      throw new Error(`No assignment matched: ${assignment}${course ? ` in course ${course}` : ""}`);
    }

    if (matches.length > 1) {
      const choices = matches
        .map((item) => `${item.title}${item.course ? ` / ${item.course}` : ""}${item.dueDateText ? ` / ${item.dueDateText}` : ""}`)
        .join("; ");
      throw new Error(`Assignment target is ambiguous. Matched ${matches.length} items: ${choices}`);
    }

    const target = matches[0];
    if (!target.activityId) {
      throw new Error(`Matched assignment has no backend activityId, so upload is blocked for safety: ${target.title}`);
    }
    return {
      ...target,
      text: [
        target.title,
        target.course ? `Course: ${target.course}` : null,
        target.dueDateText ? `Due: ${target.dueDateText}` : null,
        `activityId: ${target.activityId}`
      ].filter(Boolean).join(" | ")
    };
  }

  async #openAssignmentDetail(target) {
    const targetId = String(target.activityId);
    const url = this.#assignmentDetailUrl(target);

    await this.page.goto(url, { waitUntil: "domcontentloaded" });
    await this.page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    await this.page.waitForTimeout(2000);

    const openedId = new URLSearchParams(this.page.url().split("?")[1] ?? "").get("assignmentId");
    if (openedId === targetId) return;

    await this.#openMatchingAssignmentFallback(target);
    const fallbackId = new URLSearchParams(this.page.url().split("?")[1] ?? "").get("assignmentId");
    if (fallbackId !== targetId) {
      const debugPath = await this.#writeDebugPage("assignment-id-mismatch");
      const screenshotPath = await this.#screenshot("assignment-id-mismatch");
      throw new Error(
        `Opened assignment id ${fallbackId || "unknown"}, expected ${targetId}. Upload blocked. Debug: ${debugPath}. Screenshot: ${screenshotPath}`
      );
    }
  }

  #assignmentDetailUrl(target) {
    const params = new URLSearchParams();
    params.set("activeTabName", "0");
    params.set("assignmentId", String(target.activityId));
    if (target.assignmentType !== null && target.assignmentType !== undefined) {
      params.set("assignmentType", String(target.assignmentType));
    }
    params.set("assignmentTitle", target.title ?? "");
    if (target.evaluationStatus !== null && target.evaluationStatus !== undefined) {
      params.set("evaluationStatus", String(target.evaluationStatus));
    }
    if (target.studentGroupId !== null && target.studentGroupId !== undefined) {
      params.set("studentGroupId", String(target.studentGroupId));
    }
    if (target.isOpenEvaluation !== null && target.isOpenEvaluation !== undefined) {
      params.set("isOpenEvaluation", String(target.isOpenEvaluation));
    }
    return `https://ucloud.bupt.edu.cn/uclass/course.html#/student/assignmentDetails_fullpage?${params}`;
  }

  async submitAssignment({ confirmed }) {
    if (!confirmed) {
      throw new Error("Submission requires confirmed=true");
    }
    if (!this.page) {
      throw new Error("No active assignment page. Run upload_assignment_file first.");
    }

    const submitButton = await this.#firstVisibleLocator(this.selectors.submitButtons, { timeout: 3000 });
    if (!submitButton) {
      throw new Error("Could not find a visible submit button. Update config/selectors.json.");
    }

    await submitButton.click();
    await this.page.waitForTimeout(1500);
    await this.#screenshot("assignment-submitted");
    return {
      submitted: true,
      upload: this.currentUpload,
      screenshotDir: this.config.screenshotDir
    };
  }

  async close() {
    await this.browser?.close();
    this.browser = null;
    this.context = null;
    this.page = null;
  }

  async #openBrowser({ useStorageState }) {
    if (this.page) return;

    const launchOptions = { headless: this.config.headless };
    this.browser = await chromium.launch(launchOptions);

    const contextOptions = {
      viewport: { width: 1440, height: 1000 },
      acceptDownloads: true
    };

    if (useStorageState && fs.existsSync(this.config.storageState)) {
      contextOptions.storageState = this.config.storageState;
    } else if (useStorageState) {
      console.log("No saved session found. A manual login may be required.");
    }

    this.context = await this.browser.newContext(contextOptions);
    this.page = await this.context.newPage();
    this.#attachJsonCapture(this.page);
  }

  async #openUcloudHome() {
    await this.page.goto(this.config.ucloudUrl, { waitUntil: "domcontentloaded" });
    await this.page.waitForTimeout(1500);

    const enter = await this.#firstVisibleLocator(this.selectors.enterCloudMail, { timeout: 4000 });
    if (enter) {
      const popupPromise = this.context.waitForEvent("page", { timeout: 4000 }).catch(() => null);
      await enter.click();
      const popup = await popupPromise;
      if (popup) {
        this.page = popup;
        this.#attachJsonCapture(this.page);
      }
      await this.page.waitForLoadState("domcontentloaded").catch(() => {});
      await this.page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
      await this.page.waitForTimeout(2500);
    }
  }

  async #waitForDynamicContent() {
    await this.page.waitForTimeout(2500);
    for (const y of [500, 1000, 1600, 0]) {
      await this.page.evaluate((scrollY) => window.scrollTo(0, scrollY), y).catch(() => {});
      await this.page.mouse.wheel(0, 500).catch(() => {});
      await this.page.waitForTimeout(700);
    }
  }

  async #collectAssignmentTextBlocks() {
    const hintRegex = new RegExp(this.selectors.assignmentAreaHints.join("|"));
    const blocks = [];

    for (const frame of this.page.frames()) {
      const frameText = await this.#frameText(frame);
      if (frameText) {
        blocks.push(frameText);
      }

      const elementTexts = await frame.locator("body *").evaluateAll((elements, hintSources) => {
        const hints = new RegExp(hintSources.join("|"));
        return elements
          .map((element) => element.innerText || element.textContent || "")
          .map((text) => text.replace(/\s+/g, " ").trim())
          .filter((text) => text.length >= 4 && text.length <= 3000)
          .filter((text) => hints.test(text));
      }, this.selectors.assignmentAreaHints).catch(() => []);

      blocks.push(...elementTexts);
    }

    const unique = [...new Set(blocks)];
    return unique.filter((text) => hintRegex.test(text));
  }

  #attachJsonCapture(page) {
    page.on("response", async (response) => {
      const contentType = response.headers()["content-type"] ?? "";
      const url = response.url();
      if (!contentType.includes("json") && !/api|rest|graphql|service/i.test(url)) return;

      try {
        const json = await response.json();
        this.jsonResponses.push({
          url,
          status: response.status(),
          json
        });
        if (this.jsonResponses.length > 100) {
          this.jsonResponses.shift();
        }
      } catch {
        // Some API endpoints return non-JSON payloads despite API-like URLs.
      }
    });
  }

  async #frameText(frame) {
    const text = await frame.locator("body").innerText({ timeout: 2500 }).catch(() => "");
    return text.replace(/\s+\n/g, "\n").trim();
  }

  async #openMatchingAssignmentFallback(target) {
    await this.#openUcloudHome();
    await this.#waitForDynamicContent();

    const course = target.course;
    const assignment = target.title;
    const candidates = await this.page.locator("body *").evaluateAll((elements, query) => {
      const normalize = (value) => String(value || "").replace(/\s+/g, " ").trim();
      return elements
        .map((element, index) => ({ index, text: normalize(element.innerText || element.textContent) }))
        .filter((item) => item.text.includes(query.assignment))
        .filter((item) => !query.course || item.text.includes(query.course))
        .slice(0, 10);
    }, { course, assignment });

    if (candidates.length === 0) {
      throw new Error(`No assignment matched: ${assignment}`);
    }

    const chosen = candidates[0];
    const textLocator = this.page.getByText(assignment, { exact: false }).first();
    await textLocator.scrollIntoViewIfNeeded();
    await textLocator.click().catch(async () => {
      const openButton = await this.#firstVisibleLocator(this.selectors.assignmentOpenButtons, { timeout: 2000 });
      if (!openButton) throw new Error("Matched assignment text, but could not open its detail page.");
      await openButton.click();
    });

    await this.page.waitForTimeout(2000);
    return chosen;
  }

  async #uploadFile(filePath) {
    if (await this.#trySetUploadInput(filePath)) return;

    await this.#openMyAssignmentTab();
    if (await this.#trySetUploadInput(filePath)) return;

    const uploadButton = await this.#firstVisibleLocator(this.selectors.uploadButtons, { timeout: 3000 });
    if (!uploadButton) {
      const debugPath = await this.#writeDebugPage("upload-button-not-found");
      const screenshotPath = await this.#screenshot("upload-button-not-found");
      throw new Error(
        `Could not find upload input or upload button after opening 我的作业. Debug: ${debugPath}. Screenshot: ${screenshotPath}`
      );
    }

    const chooserPromise = this.page.waitForEvent("filechooser", { timeout: 5000 }).catch(() => null);
    await uploadButton.click();
    const chooser = await chooserPromise;
    if (chooser) {
      await chooser.setFiles(filePath);
      await this.page.waitForTimeout(1000);
      return;
    }

    await this.page.waitForTimeout(1000);
    if (await this.#trySetUploadInput(filePath)) return;

    const debugPath = await this.#writeDebugPage("upload-filechooser-not-found");
    const screenshotPath = await this.#screenshot("upload-filechooser-not-found");
    throw new Error(
      `Clicked upload button but no file chooser or file input appeared. Debug: ${debugPath}. Screenshot: ${screenshotPath}`
    );
  }

  async #openMyAssignmentTab() {
    const tabSelectors = this.selectors.myAssignmentTabs ?? [];
    const tab = await this.#firstVisibleLocator(tabSelectors, { timeout: 3000 });
    if (!tab) return false;

    await tab.scrollIntoViewIfNeeded().catch(() => {});
    await tab.click();
    await this.page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
    await this.page.waitForTimeout(1000);
    return true;
  }

  async #trySetUploadInput(filePath) {
    for (const selector of this.selectors.uploadInputs) {
      const locator = this.page.locator(selector).first();
      if (await locator.count()) {
        await locator.setInputFiles(filePath);
        await this.page.waitForTimeout(1000);
        return true;
      }
    }
    return false;
  }

  async #firstVisibleLocator(selectors, { timeout }) {
    for (const selector of selectors) {
      const locator = selector.startsWith("role=")
        ? roleLocator(this.page, selector)
        : this.page.locator(selector).first();

      try {
        await locator.waitFor({ state: "visible", timeout });
        return locator;
      } catch {
        // Try the next configured selector.
      }
    }
    return null;
  }

  async #screenshot(name) {
    await fs.promises.mkdir(this.config.screenshotDir, { recursive: true });
    const filePath = path.join(this.config.screenshotDir, `${timestamp()}-${name}.png`);
    await this.page.screenshot({ path: filePath, fullPage: true });
    return filePath;
  }

  async #writeDebugPage(reason) {
    await fs.promises.mkdir("reports", { recursive: true });
    const debugPath = path.resolve("reports", `debug-${timestamp()}-${reason}.txt`);
    const blocks = await this.#collectAssignmentTextBlocks();
    const frameSummaries = [];

    for (const [index, frame] of this.page.frames().entries()) {
      const text = await this.#frameText(frame);
      frameSummaries.push([
        `--- FRAME ${index + 1} ---`,
        `url: ${frame.url()}`,
        text.slice(0, 8000)
      ].join("\n"));
    }

    const content = [
      `URL: ${this.page.url()}`,
      `Reason: ${reason}`,
      `Assignment-like blocks found: ${blocks.length}`,
      `JSON responses captured: ${this.jsonResponses.length}`,
      "",
      "--- ASSIGNMENT-LIKE BLOCKS ---",
      ...blocks.map((block, index) => `\n[${index + 1}]\n${block}`),
      "",
      "--- JSON RESPONSE SUMMARIES ---",
      ...this.#jsonResponseSummaries(),
      "",
      "--- FRAME TEXT SAMPLES ---",
      ...frameSummaries
    ].join("\n");

    await fs.promises.writeFile(debugPath, content, "utf8");
    return debugPath;
  }

  #jsonResponseSummaries() {
    return this.jsonResponses.slice(-40).map((response, index) => {
      const keys = collectJsonKeys(response.json).slice(0, 80).join(", ");
      const sample = JSON.stringify(response.json).slice(0, 1200);
      return [
        `\n[${index + 1}] ${response.status} ${response.url}`,
        `keys: ${keys}`,
        `sample: ${sample}`
      ].join("\n");
    });
  }
}

function roleLocator(page, selector) {
  const match = selector.match(/^role=([a-zA-Z]+)\[name=\/(.+)\/\]$/);
  if (!match) return page.locator(selector).first();
  return page.getByRole(match[1], { name: new RegExp(match[2]) }).first();
}

async function ask(question) {
  const rl = readline.createInterface({ input, output });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function collectJsonKeys(value, keys = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 20)) {
      collectJsonKeys(item, keys);
    }
    return [...keys];
  }

  if (value === null || typeof value !== "object") return [...keys];

  for (const [key, child] of Object.entries(value)) {
    keys.add(key);
    collectJsonKeys(child, keys);
  }
  return [...keys];
}

function normalizeComparable(value) {
  return String(value ?? "")
    .replace(/\s+/g, "")
    .replace(/[^\p{L}\p{N}（）()一-龥]/gu, "")
    .toLowerCase();
}
