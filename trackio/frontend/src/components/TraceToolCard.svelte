<script>
  import AnnotatableText from "./AnnotatableText.svelte";
  import {
    annotationsForTarget,
    parseToolArguments,
    textFromContent,
    toolName,
    toolSummary,
  } from "../lib/traceUtils.js";

  let {
    step,
    annotations = [],
    onSelect = () => {},
    onAnnotationClick = () => {},
  } = $props();

  let name = $derived(toolName(step.call));
  let summary = $derived(toolSummary(step.call));
  let argumentsText = $derived.by(() => {
    const value = parseToolArguments(step.call);
    if (typeof value === "string") return value;
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  });
  let resultText = $derived(textFromContent(step.result?.content));
  let argumentAnnotations = $derived(
    annotationsForTarget(
      annotations,
      step.callMessageIndex,
      step.callTarget,
    ),
  );
  let resultAnnotations = $derived(
    step.resultMessageIndex == null
      ? []
      : annotationsForTarget(
          annotations,
          step.resultMessageIndex,
          "content",
        ),
  );
  let status = $derived(
    step.isError ? "error" : step.result ? "success" : "no result",
  );
</script>

<details class:error={step.isError} class="tool-card" open={step.isError}>
  <summary>
    <span class="tool-icon">{step.isError ? "!" : "›"}</span>
    <span class="tool-name">{name}</span>
    {#if summary}<span class="tool-summary">{summary}</span>{/if}
    <span class:status-error={step.isError} class="tool-status">{status}</span>
  </summary>
  <div class="tool-body">
    <section>
      <h4>Input</h4>
      <div data-annotation-target={`${step.callMessageIndex}:${step.callTarget}`}>
        <AnnotatableText
          text={argumentsText}
          annotations={argumentAnnotations}
          messageIndex={step.callMessageIndex}
          contentTarget={step.callTarget}
          {onSelect}
          {onAnnotationClick}
          className="tool-content"
        />
      </div>
    </section>
    <section>
      <h4>Result</h4>
      {#if step.result}
        <div data-annotation-target={`${step.resultMessageIndex}:content`}>
          <AnnotatableText
            text={resultText || "(empty result)"}
            annotations={resultAnnotations}
            messageIndex={step.resultMessageIndex}
            contentTarget="content"
            {onSelect}
            {onAnnotationClick}
            className="tool-content"
          />
        </div>
      {:else}
        <p class="empty-result">No matching tool result was logged.</p>
      {/if}
    </section>
  </div>
</details>

<style>
  .tool-card {
    border: 1px solid var(--border-color-primary, #e5e7eb);
    border-left: 3px solid var(--border-color-primary, #d1d5db);
    border-radius: var(--radius-md, 6px);
    background: var(--background-fill-primary, white);
    overflow: hidden;
  }

  .tool-card.error {
    border-left-color: var(--error-text-color, #dc2626);
  }

  summary {
    display: grid;
    grid-template-columns: 22px max-content minmax(0, 1fr) max-content;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    cursor: pointer;
    list-style: none;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  .tool-icon {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: 5px;
    background: var(--background-fill-secondary, #f3f4f6);
    color: var(--body-text-color-subdued, #6b7280);
    font-weight: 700;
  }

  details[open] .tool-icon {
    transform: rotate(90deg);
  }

  details.error[open] .tool-icon,
  details.error .tool-icon {
    transform: none;
    color: var(--error-text-color, #dc2626);
  }

  .tool-name {
    font-weight: 650;
    color: var(--body-text-color, #1f2937);
  }

  .tool-summary {
    overflow: hidden;
    color: var(--body-text-color-subdued, #6b7280);
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
  }

  .tool-status {
    border-radius: 999px;
    padding: 2px 7px;
    background: color-mix(in srgb, #16a34a 12%, transparent);
    color: #15803d;
    font-size: 11px;
    font-weight: 650;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .tool-status.status-error {
    background: color-mix(in srgb, #dc2626 12%, transparent);
    color: #dc2626;
  }

  .tool-body {
    display: grid;
    gap: 12px;
    padding: 0 12px 12px 42px;
  }

  section {
    min-width: 0;
  }

  h4 {
    margin-bottom: 6px;
    color: var(--body-text-color-subdued, #6b7280);
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }

  :global(.tool-content) {
    max-height: 360px;
    overflow: auto;
    border-radius: 5px;
    padding: 10px;
    background: var(--background-fill-secondary, #f8fafc);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
  }

  .empty-result {
    color: var(--body-text-color-subdued, #6b7280);
    font-size: 13px;
  }
</style>
