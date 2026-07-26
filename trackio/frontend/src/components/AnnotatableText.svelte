<script>
  import {
    annotationColor,
    annotationSegments,
  } from "../lib/traceUtils.js";

  let {
    text = "",
    annotations = [],
    messageIndex,
    contentTarget,
    onSelect = () => {},
    onAnnotationClick = () => {},
    className = "",
  } = $props();

  let container;
  let segments = $derived(annotationSegments(text, annotations));

  function selectionOffset(range, atEnd) {
    const probe = range.cloneRange();
    probe.selectNodeContents(container);
    if (atEnd) {
      probe.setEnd(range.endContainer, range.endOffset);
    } else {
      probe.setEnd(range.startContainer, range.startOffset);
    }
    return probe.toString().length;
  }

  function handlePointerUp() {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (
      !container.contains(range.startContainer) ||
      !container.contains(range.endContainer)
    ) {
      return;
    }
    const selectedText = range.toString();
    if (!selectedText.trim()) return;
    const startOffset = selectionOffset(range, false);
    const endOffset = selectionOffset(range, true);
    const rect = range.getBoundingClientRect();
    onSelect({
      messageIndex,
      contentTarget,
      startOffset,
      endOffset,
      selectedText,
      prefix: text.slice(Math.max(0, startOffset - 64), startOffset),
      suffix: text.slice(endOffset, endOffset + 64),
      rect: {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      },
    });
  }

  function annotationTitle(items) {
    return items
      .map((annotation) => {
        const tags = annotation.tags?.length
          ? `[${annotation.tags.join(", ")}] `
          : "";
        return `${tags}${annotation.note || "Annotation"}`;
      })
      .join("\n");
  }

  function openAnnotation(event, annotation) {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    onAnnotationClick(annotation, {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
    });
  }
</script>

<pre
  bind:this={container}
  class={`annotatable-text ${className}`}
  onpointerup={handlePointerUp}
>{#each segments as segment}{#if segment.annotations.length}<button
        type="button"
        class="annotation-highlight"
        style={`--annotation-color: ${annotationColor(segment.annotations[0])}`}
        title={annotationTitle(segment.annotations)}
        onclick={(event) => openAnnotation(event, segment.annotations[0])}
      >{segment.text}</button>{:else}<span>{segment.text}</span>{/if}{/each}</pre>

<style>
  .annotatable-text {
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
    font-family: inherit;
    color: var(--body-text-color, #1f2937);
    line-height: 1.55;
    user-select: text;
  }

  .annotation-highlight {
    display: inline;
    margin: 0;
    border: 0;
    color: inherit;
    background: color-mix(in srgb, var(--annotation-color) 28%, transparent);
    border-bottom: 2px solid var(--annotation-color);
    border-radius: 2px;
    cursor: pointer;
    padding: 1px 0;
    font: inherit;
    white-space: inherit;
    user-select: text;
  }

  .annotation-highlight:hover,
  .annotation-highlight:focus-visible {
    background: color-mix(in srgb, var(--annotation-color) 42%, transparent);
    outline: none;
  }
</style>
