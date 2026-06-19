const DATE_PATTERNS = [
  /(?:截止|截止时间|due|ddl)[:：\s]*(\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}(?:日)?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?)/i,
  /(\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}(?:日)?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?)/
];

const DUE_ITEM_PATTERN = /(.{2,90}?)\s*(\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}(?:日)?\s+\d{1,2}:\d{2}(?::\d{2})?)\s*(?:截止|due|ddl)/gi;

export function parseAssignmentsFromTextBlocks(blocks) {
  const dueItems = extractDueItems(blocks);
  const sourceBlocks = dueItems.length ? dueItems : expandTextBlocks(blocks);
  const assignments = sourceBlocks
    .map((block, index) => normalizeAssignmentBlock(block, index))
    .filter(Boolean)
    .filter(isUsefulAssignment)
    .sort(compareAssignmentsByDueDate);

  return dedupeAssignments(assignments);
}

export function normalizeAssignmentBlock(block, index = 0) {
  const text = String(block || "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (!looksLikeAssignment(text)) return null;

  const dueDateText = extractDueDateText(text);
  return {
    id: `assignment-${index + 1}`,
    title: cleanTitle(extractTitle(text)),
    course: extractCourse(text),
    dueDateText,
    dueAt: dueDateText ? parseDueDate(dueDateText)?.toISOString() ?? null : null,
    sourceIndex: index,
    status: extractStatus(text),
    rawText: text
  };
}

export function compareAssignmentsByDueDate(a, b) {
  const aTime = a.dueAt ? Date.parse(a.dueAt) : Number.POSITIVE_INFINITY;
  const bTime = b.dueAt ? Date.parse(b.dueAt) : Number.POSITIVE_INFINITY;
  return aTime - bTime || a.sourceIndex - b.sourceIndex;
}

export function parseDueDate(text) {
  if (!text) return null;
  const normalized = text
    .replace(/年|[/.]/g, "-")
    .replace(/月/g, "-")
    .replace(/日/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function looksLikeAssignment(text) {
  return /作业|任务|提交|截止|ddl|due|assignment|未交|待交|已交/i.test(text);
}

function extractDueDateText(text) {
  for (const pattern of DATE_PATTERNS) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

function extractTitle(text) {
  const parts = text.split(/(?:截止|截止时间|due|ddl|状态)[:：]?/i);
  const candidate = parts[0].replace(/^(作业|任务)[:：\s]*/i, "").trim();
  return candidate.slice(0, 90) || "未命名作业";
}

function extractCourse(text) {
  const match = text.match(/课程[:：]\s*([^;，,。]+)/);
  return match?.[1]?.trim() ?? null;
}

function extractStatus(text) {
  if (/未提交|待提交|未完成/.test(text)) return "pending";
  if (/已提交|已完成/.test(text)) return "submitted";
  return "unknown";
}

function expandTextBlocks(blocks) {
  const expanded = [];
  for (const block of blocks) {
    const text = String(block || "").trim();
    if (!text) continue;
    expanded.push(text);

    const lines = text
      .split(/\r?\n|(?<=。)|(?<=；)|(?<=;)/)
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean);

    expanded.push(...lines);
    for (let index = 0; index < lines.length - 1; index += 1) {
      expanded.push(`${lines[index]} ${lines[index + 1]}`);
    }
    for (let index = 0; index < lines.length - 2; index += 1) {
      expanded.push(`${lines[index]} ${lines[index + 1]} ${lines[index + 2]}`);
    }
  }

  return [...new Set(expanded)];
}

function dedupeAssignments(assignments) {
  const seen = new Set();
  const unique = [];
  for (const assignment of assignments) {
    const key = `${assignment.title}|${assignment.dueDateText ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(assignment);
  }
  return unique;
}

function extractDueItems(blocks) {
  const items = [];
  for (const block of blocks) {
    const text = String(block || "").replace(/\s+/g, " ").trim();
    if (!text) continue;

    for (const match of text.matchAll(DUE_ITEM_PATTERN)) {
      const title = cleanTitle(match[1]);
      const due = match[2];
      if (!title || isNoiseTitle(title)) continue;
      items.push(`${title} ${due}截止`);
    }
  }
  return items;
}

function cleanTitle(title) {
  return String(title || "")
    .replace(/\s+/g, " ")
    .replace(/^(?:\d+\s*)?\[?\s*\d*\s*/, "")
    .replace(/^(?:待办|作业|任务|课程)[:：\s]*/g, "")
    .replace(/^.*(?:待办|未提交|待提交)\s+/, "")
    .replace(/^.*(?:体育部|学院|处)\s+/, "")
    .replace(/^(?:课程)?知识点/, "课程知识点")
    .replace(/\s*\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}.*$/, "")
    .replace(/[,[\]，。;；:：]+$/g, "")
    .trim();
}

function isUsefulAssignment(assignment) {
  if (!assignment.dueDateText) return false;
  return !isNoiseTitle(assignment.title);
}

function isNoiseTitle(title) {
  const text = String(title || "").trim();
  if (!text) return true;
  if (text.length > 60) return true;
  if (/^\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}/.test(text)) return true;
  if (/^(克隆|取 消|未命名作业)$/.test(text)) return true;
  if (/云邮教学空间|个人主页|我的课堂|学生号|绑定邮箱|本学期课程|访问历史|技术支持/.test(text)) return true;
  return false;
}
