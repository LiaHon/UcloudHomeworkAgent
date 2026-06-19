export function filterAssignmentsByCourse(assignments, courseFilter) {
  const normalizedFilter = normalizeText(courseFilter);
  if (!normalizedFilter) return assignments;

  return assignments.filter((assignment) => {
    const course = normalizeText(assignment.course);
    return course === normalizedFilter || course.includes(normalizedFilter);
  });
}

function normalizeText(value) {
  return String(value ?? "")
    .replace(/\s+/g, "")
    .trim();
}
