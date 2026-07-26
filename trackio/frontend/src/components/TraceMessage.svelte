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

  let role = $derived(message?.role || "message");
  let parts = $derived(
    Array.isArray(message?.content) ? message.content : null,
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
    <span>{role === "toolResult" ? "tool" : role}</span>
    {#if message?.name}<span class="message-name">{message.name}</span>{/if}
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
        />
      </div>
    </details>
  {/if}
</article>

<style>
  .message-card {
    border: 1px solid var(--border-color-primary, #e5e7eb);
    border-left: 3px solid var(--border-color-primary, #d1d5db);
    border-radius: var(--radius-md, 6px);
    padding: 13px 14px;
    background: var(--background-fill-primary, white);
  }

  .role-user {
    border-left-color: var(--primary-500, #2563eb);
    background: color-mix(in srgb, var(--primary-500, #2563eb) 4%, var(--background-fill-primary, white));
  }

  .role-assistant {
    border-left-color: #8b5cf6;
  }

  .role-system {
    border-left-color: #64748b;
  }

  header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
    color: var(--body-text-color-subdued, #6b7280);
    font-size: 10px;
    font-weight: 750;
    text-transform: uppercase;
    letter-spacing: 0.09em;
  }

  .message-name {
    border-radius: 999px;
    padding: 2px 6px;
    background: var(--background-fill-secondary, #f3f4f6);
    font-weight: 600;
    text-transform: none;
    letter-spacing: 0;
  }

  .message-parts {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .trace-image {
    max-width: 100%;
    max-height: 420px;
    border: 1px solid var(--border-color-primary, #e5e7eb);
    border-radius: var(--radius-md, 6px);
    object-fit: contain;
  }

  .reasoning-block {
    margin-top: 12px;
    border-top: 1px solid var(--border-color-primary, #e5e7eb);
    padding-top: 10px;
  }

  .reasoning-block summary {
    margin-bottom: 8px;
    color: var(--body-text-color-subdued, #6b7280);
    cursor: pointer;
    font-size: 12px;
    font-weight: 650;
  }
</style>
