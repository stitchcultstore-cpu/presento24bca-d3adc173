import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RANDOM_TOPIC_COUNT, periodAbsenceSettingKey, takeRandomTopic, validateTopicList } from "../src/lib/presento-rules.ts";

describe("Presento random topics and period absences", () => {
  it("accepts a complete list of 55 unique topics", () => {
    const result = validateTopicList(Array.from({ length: 55 }, (_, index) => `Topic ${index + 1}`));
    assert.equal(RANDOM_TOPIC_COUNT, 55);
    assert.equal(result.error, null);
    assert.equal(result.topics.length, 55);
  });

  it("rejects blank and case-insensitive duplicate topics", () => {
    const blank = validateTopicList(["", ...Array.from({ length: 54 }, (_, index) => `Topic ${index}`)]);
    assert.match(blank.error ?? "", /empty topics/i);
    const duplicate = validateTopicList(["Topic A", "topic a", ...Array.from({ length: 53 }, (_, index) => `Topic ${index}`)]);
    assert.match(duplicate.error ?? "", /unique/i);
  });

  it("consumes only the selected topic and reports an exhausted pool", () => {
    const taken = takeRandomTopic(["First", "Second", "Third"], 0.5);
    assert.equal(taken.topic, "Second");
    assert.deepEqual(taken.remaining, ["First", "Third"]);
    assert.deepEqual(takeRandomTopic([], 0.5), { topic: null, remaining: [] });
  });

  it("keeps absences distinct for each date and class period", () => {
    assert.notEqual(periodAbsenceSettingKey("2026-12-12", 1), periodAbsenceSettingKey("2026-12-12", 2));
    assert.notEqual(periodAbsenceSettingKey("2026-12-12", 1), periodAbsenceSettingKey("2026-12-13", 1));
  });
});