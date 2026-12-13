export const RANDOM_TOPIC_COUNT = 55;

export function validateTopicList(input: unknown): { topics: string[]; error: string | null } {
  if (!Array.isArray(input) || input.length !== RANDOM_TOPIC_COUNT) {
    return { topics: [], error: `Upload exactly ${RANDOM_TOPIC_COUNT} topics.` };
  }

  const topics = input.map((value) => (typeof value === "string" ? value.trim() : ""));
  if (topics.some((topic) => topic.length === 0)) {
    return { topics: [], error: "Every topic must have text; empty topics are not allowed." };
  }

  const normalized = topics.map((topic) => topic.toLocaleLowerCase());
  if (new Set(normalized).size !== topics.length) {
    return { topics: [], error: "Topics must be unique, ignoring capitalization." };
  }

  return { topics, error: null };
}

export function takeRandomTopic(
  available: readonly string[],
  random = Math.random(),
): { topic: string | null; remaining: string[] } {
  if (available.length === 0) return { topic: null, remaining: [] };
  const index = Math.min(available.length - 1, Math.floor(Math.max(0, random) * available.length));
  return {
    topic: available[index] ?? null,
    remaining: available.filter((_, position) => position !== index),
  };
}

export function periodAbsenceSettingKey(date: string, period: number): string {
  return `period_absent_${date}_${period}`;
}

export function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}