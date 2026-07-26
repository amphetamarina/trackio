import { describe, expect, it } from "vitest";
import {
  annotationSegments,
  buildTraceTimeline,
  finalAssistantText,
  parseToolArguments,
  resolveAnnotationRange,
  toolSummary,
} from "./traceUtils.js";

describe("trace utilities", () => {
  it("uses the final non-empty assistant response for previews", () => {
    expect(
      finalAssistantText([
        { role: "user", content: "question" },
        { role: "assistant", content: "", tool_calls: [{ id: "call-1" }] },
        { role: "tool", tool_call_id: "call-1", content: "result" },
        { role: "assistant", content: "final answer" },
      ]),
    ).toBe("final answer");
  });

  it("pairs tool calls with their results", () => {
    const timeline = buildTraceTimeline([
      { role: "user", content: "read a file" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "call-1",
            type: "function",
            function: {
              name: "read",
              arguments: JSON.stringify({ path: "README.md" }),
            },
          },
        ],
      },
      { role: "tool", tool_call_id: "call-1", content: "contents" },
      { role: "assistant", content: "done" },
    ]);

    expect(timeline.map((entry) => entry.kind)).toEqual([
      "message",
      "tool",
      "message",
    ]);
    expect(timeline[1].result.content).toBe("contents");
    expect(timeline[1].resultMessageIndex).toBe(2);
    expect(parseToolArguments(timeline[1].call)).toEqual({ path: "README.md" });
    expect(toolSummary(timeline[1].call)).toBe("README.md");
  });

  it("recovers moved annotation anchors from quote context", () => {
    const annotation = {
      start_offset: 0,
      end_offset: 5,
      selected_text: "claim",
      prefix: "second ",
      suffix: " here",
    };
    expect(
      resolveAnnotationRange("claim first; second claim here", annotation),
    ).toEqual({ start: 20, end: 25 });
  });

  it("splits overlapping annotations into highlighted segments", () => {
    const annotations = [
      { id: "a", start_offset: 1, end_offset: 4, selected_text: "bcd" },
      { id: "b", start_offset: 3, end_offset: 5, selected_text: "de" },
    ];
    expect(annotationSegments("abcdef", annotations)).toEqual([
      { text: "a", annotations: [] },
      { text: "bc", annotations: [annotations[0]] },
      { text: "d", annotations },
      { text: "e", annotations: [annotations[1]] },
      { text: "f", annotations: [] },
    ]);
  });
});
