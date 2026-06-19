const TITLE_KEYS = [
  "title",
  "name",
  "homeworkName",
  "activityName",
  "workName",
  "assignmentName",
  "taskName",
  "zyName",
  "zyMc",
  "bt"
];

const DUE_KEYS = [
  "deadline",
  "dueDate",
  "dueTime",
  "endTime",
  "endDate",
  "submitEndTime",
  "closeTime",
  "jzsj"
];

const COURSE_KEYS = [
  "courseName",
  "siteName",
  "courseTitle",
  "className",
  "teachingClassName",
  "teachClassName",
  "lessonName",
  "curriculumName",
  "kcName",
  "kcmc",
  "course"
];

export function mergeAssignmentsWithBackend(assignments, jsonResponses) {
  const hints = extractBackendAssignmentHints(jsonResponses);
  return assignments.map((assignment) => {
    const hint = hints.find((candidate) => isHintForAssignment(candidate, assignment));
    if (!hint?.course || assignment.course) return assignment;
    return { ...assignment, course: hint.course };
  });
}

export function extractBackendAssignments(jsonResponses) {
  const assignments = [];
  for (const response of jsonResponses ?? []) {
    traverseJson(response.json, [], (node) => {
      if (!isPlainObject(node)) return;
      if (!Array.isArray(node.undoneList)) return;

      for (const [index, item] of node.undoneList.entries()) {
        const title = cleanText(item.activityName);
        const dueDateText = findDateInText(item.endTime);
        if (!title || !dueDateText) continue;

        assignments.push({
          id: item.activityId ? `activity-${item.activityId}` : `backend-assignment-${index + 1}`,
          title,
          course: isLikelyCourseName(item.siteName) ? cleanText(item.siteName) : null,
          dueDateText: normalizeDateToken(dueDateText),
          dueAt: parseBackendDate(dueDateText)?.toISOString() ?? null,
          sourceIndex: index,
          status: "pending",
          activityId: item.activityId ?? null,
          assignmentType: item.assignmentType ?? null,
          evaluationStatus: item.evaluationStatus ?? null,
          studentGroupId: item.studentGroupId ?? null,
          isOpenEvaluation: item.isOpenEvaluation ?? null,
          rawText: `${title} ${dueDateText}截止`,
          sourceUrl: response.url
        });
      }
    });
  }

  return dedupeBackendAssignments(assignments).sort((a, b) => {
    const aTime = a.dueAt ? Date.parse(a.dueAt) : Number.POSITIVE_INFINITY;
    const bTime = b.dueAt ? Date.parse(b.dueAt) : Number.POSITIVE_INFINITY;
    return aTime - bTime || a.sourceIndex - b.sourceIndex;
  });
}

export function extractBackendAssignmentHints(jsonResponses) {
  const hints = [];
  for (const response of jsonResponses ?? []) {
    traverseJson(response.json, [], (node, ancestors) => {
      if (!isPlainObject(node)) return;

      const title = findFirstString(node, TITLE_KEYS);
      const dueDateText = findFirstDateString(node, DUE_KEYS) ?? findDateInText(JSON.stringify(node));
      const course = findCourseName(node, ancestors);

      if (!title && !course) return;
      hints.push({
        title: title ? cleanText(title) : null,
        dueDateText,
        course,
        sourceUrl: response.url
      });
    });
  }

  return hints.filter((hint) => hint.title || hint.course);
}

function isHintForAssignment(hint, assignment) {
  const assignmentTitle = normalizeComparable(assignment.title);
  const hintTitle = normalizeComparable(hint.title);
  if (!assignmentTitle || !hintTitle) return false;

  const titleMatches =
    hintTitle.includes(assignmentTitle) ||
    assignmentTitle.includes(hintTitle) ||
    overlapScore(assignmentTitle, hintTitle) >= 0.72;

  if (!titleMatches) return false;
  if (!assignment.dueDateText || !hint.dueDateText) return true;

  return normalizeDateToken(hint.dueDateText) === normalizeDateToken(assignment.dueDateText);
}

function findCourseName(node, ancestors) {
  const direct = findFirstString(node, COURSE_KEYS);
  if (isLikelyCourseName(direct)) return cleanText(direct);

  for (const ancestor of [...ancestors].reverse()) {
    const value = findFirstString(ancestor, COURSE_KEYS);
    if (isLikelyCourseName(value)) return cleanText(value);
  }

  return null;
}

function findFirstString(node, keys) {
  for (const key of keys) {
    const value = node[key];
    if (typeof value === "string" && value.trim()) return value;
    if (isPlainObject(value)) {
      const nested = findFirstString(value, ["name", "title", "courseName"]);
      if (nested) return nested;
    }
  }

  const lowerKeys = new Map(Object.keys(node).map((key) => [key.toLowerCase(), key]));
  for (const key of keys) {
    const actual = lowerKeys.get(key.toLowerCase());
    const value = actual ? node[actual] : null;
    if (typeof value === "string" && value.trim()) return value;
  }

  return null;
}

function findFirstDateString(node, keys) {
  for (const key of keys) {
    const value = node[key];
    if (typeof value === "string") {
      const date = findDateInText(value);
      if (date) return date;
    }
    if (typeof value === "number" && String(value).length >= 10) {
      const date = new Date(value < 10_000_000_000 ? value * 1000 : value);
      if (!Number.isNaN(date.getTime())) return formatDate(date);
    }
  }
  return null;
}

function findDateInText(text) {
  const match = String(text || "").match(/\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}(?:日)?(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?/);
  return match?.[0] ?? null;
}

function traverseJson(node, ancestors, visit) {
  if (Array.isArray(node)) {
    for (const item of node) {
      traverseJson(item, ancestors, visit);
    }
    return;
  }

  if (!isPlainObject(node)) return;
  visit(node, ancestors);

  const nextAncestors = [...ancestors, node];
  for (const value of Object.values(node)) {
    traverseJson(value, nextAncestors, visit);
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isLikelyCourseName(value) {
  const text = cleanText(value);
  if (!text) return false;
  if (text.length < 2 || text.length > 40) return false;
  if (/作业|截止|提交|上传|http|\.pdf|\.doc|\.zip/i.test(text)) return false;
  return true;
}

function cleanText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function normalizeComparable(value) {
  return cleanText(value).replace(/[^\p{L}\p{N}（）()一-龥]/gu, "").toLowerCase();
}

function normalizeDateToken(value) {
  return cleanText(value)
    .replace(/年|[/.]/g, "-")
    .replace(/月/g, "-")
    .replace(/日/g, "")
    .replace(/[ T]/g, " ")
    .slice(0, 16);
}

function parseBackendDate(text) {
  const normalized = normalizeDateToken(text);
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function dedupeBackendAssignments(assignments) {
  const seen = new Set();
  const unique = [];
  for (const assignment of assignments) {
    const key = `${assignment.title}|${assignment.dueDateText}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(assignment);
  }
  return unique;
}

function overlapScore(a, b) {
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length > b.length ? a : b;
  if (!shorter.length) return 0;

  let common = 0;
  for (const char of shorter) {
    if (longer.includes(char)) common += 1;
  }
  return common / shorter.length;
}

function formatDate(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
