export function textFromContent(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (typeof part?.text === "string") return part.text;
        if (typeof part?.content === "string") return part.content;
        if (
          part?._type === "trackio.image" ||
          part?.type === "image" ||
          part?.type === "input_image" ||
          part?.type === "image_url"
        ) {
          return "[image]";
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (typeof content?.text === "string") return content.text;
  if (content == null) return "";
  try {
    return JSON.stringify(content, null, 2);
  } catch {
    return String(content);
  }
}

export function finalAssistantText(messages) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role !== "assistant") continue;
    const text = textFromContent(message.content).trim();
    if (text) return text;
  }
  return "";
}

export function parseToolArguments(toolCall) {
  const raw = toolCall?.function?.arguments ?? toolCall?.arguments ?? {};
  if (typeof raw !== "string") return raw ?? {};
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function toolName(toolCall) {
  return toolCall?.function?.name ?? toolCall?.name ?? "tool";
}

export function toolSummary(toolCall) {
  const name = toolName(toolCall);
  const args = parseToolArguments(toolCall);
  if (typeof args === "string") {
    return args.split("\n")[0].slice(0, 120);
  }
  if (!args || typeof args !== "object") return "";
  if (name === "bash" && typeof args.command === "string") {
    return args.command.split("\n")[0].slice(0, 120);
  }
  for (const key of ["path", "query", "pattern", "url", "name"]) {
    if (typeof args[key] === "string") return args[key].slice(0, 120);
  }
  const keys = Object.keys(args);
  if (!keys.length) return "";
  return keys.slice(0, 3).join(", ");
}

function toolResultId(message) {
  return message?.tool_call_id ?? message?.toolCallId ?? message?.id ?? null;
}

export function buildTraceTimeline(messages) {
  const resultsById = new Map();
  messages.forEach((message, messageIndex) => {
    if (message?.role !== "tool" && message?.role !== "toolResult") return;
    const id = toolResultId(message);
    if (id != null) resultsById.set(String(id), { message, messageIndex });
  });

  const consumedResults = new Set();
  const timeline = [];
  messages.forEach((message, messageIndex) => {
    const functionCall = message?.function_call ?? null;
    const calls = Array.isArray(message?.tool_calls)
      ? message.tool_calls
      : functionCall
        ? [functionCall]
        : [];
    if (calls.length) {
      const visibleText = textFromContent(message.content).trim();
      if (visibleText || message.reasoning_content) {
        timeline.push({ kind: "message", message, messageIndex });
      }
      calls.forEach((call, callIndex) => {
        const callId = call?.id ?? call?.tool_call_id ?? `${messageIndex}:${callIndex}`;
        const result = resultsById.get(String(callId)) ?? null;
        if (result) consumedResults.add(result.messageIndex);
        const resultMessage = result?.message ?? null;
        timeline.push({
          kind: "tool",
          call,
          callIndex,
          callMessageIndex: messageIndex,
          callTarget: functionCall ? "function_call" : `tool_calls:${callIndex}`,
          result: resultMessage,
          resultMessageIndex: result?.messageIndex ?? null,
          isError: Boolean(
            resultMessage?.is_error ||
              resultMessage?.isError ||
              resultMessage?.status === "error",
          ),
        });
      });
      return;
    }
    if (
      (message?.role === "tool" || message?.role === "toolResult") &&
      consumedResults.has(messageIndex)
    ) {
      return;
    }
    timeline.push({ kind: "message", message, messageIndex });
  });
  return timeline;
}

export function annotationsForTarget(
  annotations,
  messageIndex,
  contentTarget,
) {
  return annotations.filter(
    (annotation) =>
      annotation.message_index === messageIndex &&
      annotation.content_target === contentTarget,
  );
}

export function resolveAnnotationRange(text, annotation) {
  const start = Number(annotation.start_offset);
  const end = Number(annotation.end_offset);
  const exact = annotation.selected_text ?? "";
  const prefix = annotation.prefix ?? "";
  const suffix = annotation.suffix ?? "";
  const offsetPrefix = text.slice(Math.max(0, start - prefix.length), start);
  const offsetSuffix = text.slice(end, end + suffix.length);
  if (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 0 &&
    end > start &&
    end <= text.length &&
    text.slice(start, end) === exact &&
    (!prefix || offsetPrefix === prefix) &&
    (!suffix || offsetSuffix === suffix)
  ) {
    return { start, end };
  }
  if (!exact) return null;
  const matches = [];
  let from = 0;
  while (from <= text.length) {
    const index = text.indexOf(exact, from);
    if (index < 0) break;
    matches.push({ start: index, end: index + exact.length });
    from = index + Math.max(1, exact.length);
  }
  if (!matches.length) return null;
  const scored = matches.map((match) => {
    const actualPrefix = text.slice(
      Math.max(0, match.start - prefix.length),
      match.start,
    );
    const actualSuffix = text.slice(match.end, match.end + suffix.length);
    return {
      ...match,
      score:
        (prefix && actualPrefix === prefix ? 1 : 0) +
        (suffix && actualSuffix === suffix ? 1 : 0),
    };
  });
  scored.sort((left, right) => right.score - left.score || left.start - right.start);
  return { start: scored[0].start, end: scored[0].end };
}

export function annotationSegments(text, annotations) {
  const ranges = annotations
    .map((annotation) => {
      const range = resolveAnnotationRange(text, annotation);
      return range ? { ...range, annotation } : null;
    })
    .filter(Boolean);
  if (!ranges.length) return [{ text, annotations: [] }];
  const boundaries = new Set([0, text.length]);
  ranges.forEach((range) => {
    boundaries.add(range.start);
    boundaries.add(range.end);
  });
  const sorted = [...boundaries].sort((left, right) => left - right);
  const segments = [];
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const start = sorted[index];
    const end = sorted[index + 1];
    if (end <= start) continue;
    segments.push({
      text: text.slice(start, end),
      annotations: ranges
        .filter((range) => range.start <= start && range.end >= end)
        .map((range) => range.annotation),
    });
  }
  return segments;
}

export function annotationColor(annotation) {
  const source = annotation?.tags?.[0] || annotation?.id || "annotation";
  let hash = 0;
  for (const character of source) {
    hash = (hash * 31 + character.charCodeAt(0)) | 0;
  }
  return `hsl(${Math.abs(hash) % 360} 72% 48%)`;
}
