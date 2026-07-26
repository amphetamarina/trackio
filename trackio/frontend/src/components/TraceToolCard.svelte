<script>
  import AnnotatableText from "./AnnotatableText.svelte";
  import {
    languageLabel,
    toolResultLanguage,
  } from "../lib/contentRendering.js";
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
  let parsedArguments = $derived(parseToolArguments(step.call));
  let argumentsText = $derived.by(() => {
    if (typeof parsedArguments === "string") return parsedArguments;
    try {
      return JSON.stringify(parsedArguments, null, 2);
    } catch {
      return String(parsedArguments);
    }
  });
  let inputLanguage = $derived(
    typeof parsedArguments === "string"
      ? name === "bash"
        ? "bash"
        : "plaintext"
      : "json",
  );
  let resultText = $derived(textFromContent(step.result?.content));
  let resultLanguage = $derived(toolResultLanguage(step.call, resultText));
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
      <div class="tool-section-heading">
        <h4>Input</h4>
        <span>{languageLabel(inputLanguage)}</span>
      </div>
      <div data-annotation-target={`${step.callMessageIndex}:${step.callTarget}`}>
        <AnnotatableText
          text={argumentsText}
          annotations={argumentAnnotations}
          messageIndex={step.callMessageIndex}
          contentTarget={step.callTarget}
          {onSelect}
          {onAnnotationClick}
          format="code"
          language={inputLanguage}
          className="tool-content"
        />
      </div>
    </section>
    <section>
      <div class="tool-section-heading">
        <h4>Result</h4>
        {#if step.result}<span>{languageLabel(resultLanguage)}</span>{/if}
      </div>
      {#if step.result}
        <div data-annotation-target={`${step.resultMessageIndex}:content`}>
          <AnnotatableText
            text={resultText || "(empty result)"}
            annotations={resultAnnotations}
            messageIndex={step.resultMessageIndex}
            contentTarget="content"
            {onSelect}
            {onAnnotationClick}
            format="code"
            language={resultLanguage}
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
    width: min(100%, 980px);
    margin: 0 auto;
    overflow: hidden;
    border: 1px solid var(--border-color-primary, #dedcd6);
    border-radius: 8px;
    background: var(--background-fill-primary, white);
    font-family: var(--trace-font-ui, sans-serif);
    box-shadow: 0 1px 0 rgb(0 0 0 / 2%);
  }

  .tool-card.error {
    border-color: color-mix(in srgb, var(--error-text-color, #dc2626) 42%, var(--border-color-primary, #dedcd6));
  }

  summary {
    display: grid;
    grid-template-columns: 24px max-content minmax(0, 1fr) max-content;
    align-items: center;
    gap: 10px;
    min-height: 48px;
    padding: 9px 13px;
    cursor: pointer;
    list-style: none;
  }

  summary:hover {
    background: color-mix(in srgb, var(--background-fill-secondary, #f8fafc) 72%, transparent);
  }

  summary::-webkit-details-marker {
    display: none;
  }

  .tool-icon {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 5px;
    background: var(--background-fill-secondary, #f2f2ef);
    color: var(--body-text-color-subdued, #626262);
    font-size: 15px;
    font-weight: 700;
    transition: transform 0.15s ease;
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
    color: var(--body-text-color, #242424);
    font-size: 13px;
    font-weight: 720;
  }

  .tool-summary {
    overflow: hidden;
    color: var(--body-text-color-subdued, #686868);
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--trace-font-code, monospace);
    font-size: 12px;
    letter-spacing: -0.015em;
  }

  .tool-status {
    border-radius: 999px;
    padding: 3px 8px;
    background: color-mix(in srgb, #16a34a 11%, transparent);
    color: #15803d;
    font-size: 9px;
    font-weight: 750;
    text-transform: uppercase;
    letter-spacing: 0.075em;
  }

  .tool-status.status-error {
    background: color-mix(in srgb, #dc2626 11%, transparent);
    color: #dc2626;
  }

  .tool-body {
    display: grid;
    gap: 18px;
    border-top: 1px solid var(--border-color-primary, #e5e7eb);
    padding: 17px 18px 19px 47px;
  }

  section {
    min-width: 0;
  }

  .tool-section-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 7px;
  }

  .tool-section-heading h4,
  .tool-section-heading span {
    color: var(--body-text-color-subdued, #686868);
    font-size: 9px;
    font-weight: 750;
    text-transform: uppercase;
    letter-spacing: 0.105em;
  }

  .tool-section-heading span {
    font-weight: 600;
    letter-spacing: 0.06em;
  }

  :global(.tool-content) {
    max-height: 520px;
    overflow: auto;
    border: 1px solid color-mix(in srgb, var(--border-color-primary, #e5e7eb) 80%, transparent);
    border-radius: 7px;
    background: color-mix(in srgb, var(--background-fill-secondary, #f7f7f4) 86%, var(--background-fill-primary, white));
  }

  :global(.tool-content .code-block) {
    padding: 16px;
  }

  :global(.tool-content .code-block::before) {
    display: none;
  }

  .empty-result {
    color: var(--body-text-color-subdued, #686868);
    font-size: 13px;
  }

  @media (max-width: 720px) {
    summary {
      grid-template-columns: 24px max-content minmax(0, 1fr);
    }

    .tool-status {
      display: none;
    }

    .tool-body {
      padding-left: 18px;
    }
  }
</style>
