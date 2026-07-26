<script>
  import AnnotatableText from "./AnnotatableText.svelte";
  import { getMediaUrl } from "../lib/api.js";
  import {
    annotationsForTarget,
    textFromContent,
  } from "../lib/traceUtils.js";

  let {
    message,
    messageIndex,
    annotations = [],
    onSelect = () => {},
    onAnnotationClick = () => {},
  } = $props();

  let showSource = $state(false);
  let role = $derived(message?.role || "message");
  let parts = $derived(
    Array.isArray(message?.content) ? message.content : null,
  );
  let sourceAvailable = $derived(
    Boolean(
      (typeof message?.content === "string" && message.content) ||
        message?.reasoning_content ||
        parts?.some(
          (part) =>
            typeof part === "string" ||
            typeof part?.text === "string" ||
            typeof part?.content === "string",
        ),
    ),
  );

  function isImagePart(part) {
    return (
      part?._type === "trackio.image" ||
      part?.type === "image" ||
      part?.type === "input_image" ||
      part?.type === "image_url"
    );
  }

  function imageSrc(part) {
    if (part?.file_path) return getMediaUrl(part.file_path);
    if (part?.image_url?.url) return part.image_url.url;
    if (typeof part?.url === "string") return part.url;
    return "";
  }

  function imageAlt(part) {
    return part?.caption || part?.alt || "Trace image";
  }

  function targetAnnotations(contentTarget) {
    return annotationsForTarget(annotations, messageIndex, contentTarget);
  }
</script>

<article class={`message-card role-${role}`}>
  <header>
    <span class="role-marker"></span>
    <span>{role === "toolResult" ? "tool" : role.replaceAll("_", " ")}</span>
    {#if message?.name}<span class="message-name">{message.name}</span>{/if}
    {#if sourceAvailable}
      <button
        type="button"
        class="source-toggle"
        aria-label={showSource ? "Show rendered Markdown" : "Show Markdown source"}
        onclick={() => (showSource = !showSource)}
      >{showSource ? "Rendered" : "Source"}</button>
    {/if}
  </header>

  {#if typeof message?.content === "string"}
    {#if message.content}
      <div data-annotation-target={`${messageIndex}:content`}>
        <AnnotatableText
          text={message.content}
          annotations={targetAnnotations("content")}
          {messageIndex}
          contentTarget="content"
          {onSelect}
          {onAnnotationClick}
          format={showSource ? "code" : "markdown"}
          language={showSource ? "markdown" : "plaintext"}
          className={showSource ? "message-source" : "message-content"}
        />
      </div>
    {/if}
  {:else if parts}
    <div class="message-parts">
      {#each parts as part, partIndex}
        {#if isImagePart(part)}
          <img class="trace-image" src={imageSrc(part)} alt={imageAlt(part)} />
        {:else}
          {@const contentTarget = `content:${partIndex}`}
          {@const partText = textFromContent(part)}
          {#if partText}
            <div data-annotation-target={`${messageIndex}:${contentTarget}`}>
              <AnnotatableText
                text={partText}
                annotations={targetAnnotations(contentTarget)}
                {messageIndex}
                {contentTarget}
                {onSelect}
                {onAnnotationClick}
                format={showSource ? "code" : "markdown"}
                language={showSource ? "markdown" : "plaintext"}
                className={showSource ? "message-source" : "message-content"}
              />
            </div>
          {/if}
        {/if}
      {/each}
    </div>
  {/if}

  {#if typeof message?.reasoning_content === "string" && message.reasoning_content}
    <details class="reasoning-block">
      <summary>Reasoning</summary>
      <div data-annotation-target={`${messageIndex}:reasoning_content`}>
        <AnnotatableText
          text={message.reasoning_content}
          annotations={targetAnnotations("reasoning_content")}
          {messageIndex}
          contentTarget="reasoning_content"
          {onSelect}
          {onAnnotationClick}
          format={showSource ? "code" : "markdown"}
          language={showSource ? "markdown" : "plaintext"}
          className={showSource ? "message-source" : "reasoning-content"}
        />
      </div>
    </details>
  {/if}
</article>

<style>
  .message-card {
    --message-accent: var(--border-color-primary, #d7d5cf);
    width: min(100%, 760px);
    margin: 0 auto;
    border-bottom: 1px solid color-mix(in srgb, var(--border-color-primary, #e5e7eb) 72%, transparent);
    padding: 23px 4px 27px;
    color: var(--body-text-color, #242424);
  }

  .role-user {
    --message-accent: var(--color-accent, #f97316);
  }

  .role-assistant {
    --message-accent: #8b5cf6;
  }

  .role-system {
    --message-accent: #64748b;
    border: 1px solid var(--border-color-primary, #e5e7eb);
    border-radius: 8px;
    padding: 18px 20px 20px;
    background: color-mix(in srgb, var(--background-fill-secondary, #f8fafc) 74%, transparent);
  }

  .role-tool_call {
    --message-accent: #64748b;
    padding-top: 14px;
    padding-bottom: 18px;
  }

  header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 11px;
    color: var(--body-text-color-subdued, #5f5f5f);
    font-family: var(--trace-font-ui, sans-serif);
    font-size: 10px;
    font-weight: 750;
    text-transform: uppercase;
    letter-spacing: 0.115em;
  }

  .role-marker {
    width: 14px;
    height: 2px;
    border-radius: 999px;
    background: var(--message-accent);
  }

  .message-name {
    border-radius: 999px;
    padding: 2px 7px;
    background: var(--background-fill-secondary, #f3f4f6);
    font-weight: 600;
    text-transform: none;
    letter-spacing: 0;
  }

  .source-toggle {
    margin-left: auto;
    border: 0;
    padding: 3px 0 3px 8px;
    background: transparent;
    color: var(--body-text-color-subdued, #626262);
    cursor: pointer;
    font: inherit;
    text-transform: none;
    letter-spacing: 0.02em;
  }

  .source-toggle:hover {
    color: var(--body-text-color, #242424);
  }

  .message-parts {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .trace-image {
    display: block;
    max-width: 100%;
    max-height: 560px;
    margin: 8px auto;
    border: 1px solid var(--border-color-primary, #e5e7eb);
    border-radius: 8px;
    background: var(--background-fill-secondary, #f8fafc);
    object-fit: contain;
  }

  .reasoning-block {
    margin-top: 18px;
    border-top: 1px solid color-mix(in srgb, var(--border-color-primary, #e5e7eb) 72%, transparent);
    padding-top: 12px;
  }

  .reasoning-block summary {
    margin-bottom: 11px;
    color: var(--body-text-color-subdued, #626262);
    cursor: pointer;
    font-family: var(--trace-font-ui, sans-serif);
    font-size: 12px;
    font-weight: 650;
    letter-spacing: 0.01em;
  }

  :global(.message-source) {
    max-height: 520px;
    overflow: auto;
    border: 1px solid var(--border-color-primary, #e5e7eb);
    border-radius: 7px;
    background: var(--background-fill-secondary, #f8fafc);
  }

  :global(.message-source .code-block::before) {
    content: "Markdown source";
  }

  :global(.reasoning-content) {
    color: var(--body-text-color-subdued, #4f4f4f);
    font-family: var(--trace-font-ui, sans-serif);
    font-size: 14px;
    line-height: 1.65;
    letter-spacing: 0;
  }

  :global(.role-system .message-content) {
    font-family: var(--trace-font-ui, sans-serif);
    font-size: 14px;
    line-height: 1.6;
    letter-spacing: 0;
  }

  @media (max-width: 720px) {
    .message-card {
      padding-right: 0;
      padding-left: 0;
    }
  }
</style>
