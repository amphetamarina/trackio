<script>
  import { onMount } from "svelte";
  import {
    annotationColor,
    resolveAnnotationRange,
  } from "../lib/traceUtils.js";
  import {
    escapeHtml,
    renderCode,
    renderMarkdown,
  } from "../lib/contentRendering.js";

  let {
    text = "",
    annotations = [],
    messageIndex,
    contentTarget,
    onSelect = () => {},
    onAnnotationClick = () => {},
    className = "",
    format = "plain",
    language = "plaintext",
  } = $props();

  let container;
  let renderedHtml = $derived.by(() => {
    if (format === "markdown") return renderMarkdown(text);
    if (format === "code") return renderCode(text, language);
    return `<span>${escapeHtml(text)}</span>`;
  });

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

  function decorateAnnotations(items) {
    const walker = document.createTreeWalker(
      container,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          return node.data
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_REJECT;
        },
      },
    );
    const nodes = [];
    let fullText = "";
    while (walker.nextNode()) {
      const node = walker.currentNode;
      nodes.push({ node, start: fullText.length, end: fullText.length + node.data.length });
      fullText += node.data;
    }
    const ranges = items
      .map((annotation) => {
        const range = resolveAnnotationRange(fullText, annotation);
        return range ? { ...range, annotation } : null;
      })
      .filter(Boolean);
    if (!ranges.length) return;

    nodes.forEach(({ node, start, end }) => {
      const localRanges = ranges.filter(
        (range) => range.start < end && range.end > start,
      );
      if (!localRanges.length) return;
      const boundaries = new Set([0, node.data.length]);
      localRanges.forEach((range) => {
        boundaries.add(Math.max(0, range.start - start));
        boundaries.add(Math.min(node.data.length, range.end - start));
      });
      const sorted = [...boundaries].sort((left, right) => left - right);
      const fragment = document.createDocumentFragment();
      for (let index = 0; index < sorted.length - 1; index += 1) {
        const segmentStart = sorted[index];
        const segmentEnd = sorted[index + 1];
        const segmentText = node.data.slice(segmentStart, segmentEnd);
        const active = localRanges.filter(
          (range) =>
            range.start <= start + segmentStart &&
            range.end >= start + segmentEnd,
        );
        if (!active.length) {
          fragment.append(document.createTextNode(segmentText));
          continue;
        }
        const mark = document.createElement("mark");
        mark.className = "annotation-highlight";
        mark.dataset.annotationId = active[0].annotation.id;
        mark.style.setProperty(
          "--annotation-color",
          annotationColor(active[0].annotation),
        );
        mark.title = annotationTitle(
          active.map((range) => range.annotation),
        );
        mark.tabIndex = 0;
        mark.setAttribute("role", "button");
        mark.textContent = segmentText;
        fragment.append(mark);
      }
      node.replaceWith(fragment);
    });
  }

  $effect(() => {
    const html = renderedHtml;
    const items = annotations;
    if (!container) return;
    container.innerHTML = html;
    decorateAnnotations(items);
  });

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
    const contentText = container.textContent || "";
    const startOffset = selectionOffset(range, false);
    const endOffset = selectionOffset(range, true);
    const rect = range.getBoundingClientRect();
    onSelect({
      messageIndex,
      contentTarget,
      startOffset,
      endOffset,
      selectedText,
      prefix: contentText.slice(Math.max(0, startOffset - 64), startOffset),
      suffix: contentText.slice(endOffset, endOffset + 64),
      rect: {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      },
    });
  }

  function openAnnotation(element) {
    const annotation = annotations.find(
      (item) => item.id === element.dataset.annotationId,
    );
    if (!annotation) return;
    window.getSelection()?.removeAllRanges();
    const rect = element.getBoundingClientRect();
    onAnnotationClick(annotation, {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
    });
  }

  function handleClick(event) {
    const highlight = event.target.closest?.(".annotation-highlight");
    if (!highlight || !container.contains(highlight)) return;
    event.preventDefault();
    event.stopPropagation();
    openAnnotation(highlight);
  }

  function handleKeydown(event) {
    if (!event.target.matches?.(".annotation-highlight")) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    openAnnotation(event.target);
  }

  onMount(() => {
    container.addEventListener("pointerup", handlePointerUp);
    container.addEventListener("click", handleClick);
    container.addEventListener("keydown", handleKeydown);
    return () => {
      container.removeEventListener("pointerup", handlePointerUp);
      container.removeEventListener("click", handleClick);
      container.removeEventListener("keydown", handleKeydown);
    };
  });
</script>

<div
  bind:this={container}
  class={`annotatable-text format-${format} ${className}`}
></div>

<style>
  .annotatable-text {
    color: var(--body-text-color, #1f2937);
    user-select: text;
  }

  .format-plain {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: inherit;
    line-height: 1.65;
  }

  .format-markdown {
    color: var(--body-text-color, #242424);
    font-family: var(
      --trace-font-reading,
      Charter, "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif
    );
    font-size: 17px;
    line-height: 1.68;
    letter-spacing: -0.006em;
    overflow-wrap: anywhere;
  }

  .format-code {
    font-family: var(
      --trace-font-code,
      "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace
    );
    font-size: 13px;
    line-height: 1.62;
  }

  :global(.annotatable-text p) {
    margin: 0 0 1em;
  }

  :global(.annotatable-text p:last-child) {
    margin-bottom: 0;
  }

  :global(.annotatable-text h1),
  :global(.annotatable-text h2),
  :global(.annotatable-text h3),
  :global(.annotatable-text h4),
  :global(.annotatable-text h5),
  :global(.annotatable-text h6) {
    margin: 1.55em 0 0.55em;
    color: var(--body-text-color, #1f2937);
    font-family: var(--trace-font-reading, Georgia, serif);
    font-weight: 650;
    line-height: 1.2;
    letter-spacing: -0.025em;
  }

  :global(.annotatable-text h1:first-child),
  :global(.annotatable-text h2:first-child),
  :global(.annotatable-text h3:first-child),
  :global(.annotatable-text .markdown-heading:first-child) {
    margin-top: 0;
  }

  :global(.annotatable-text h1) {
    font-size: 1.65em;
  }

  :global(.annotatable-text h2) {
    font-size: 1.38em;
  }

  :global(.annotatable-text h3) {
    font-size: 1.16em;
  }

  :global(.annotatable-text h4),
  :global(.annotatable-text h5),
  :global(.annotatable-text h6) {
    font-family: var(--trace-font-ui, sans-serif);
    font-size: 0.82em;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  :global(.annotatable-text .markdown-heading) {
    font-family: var(--trace-font-reading, Georgia, serif);
    font-weight: 650;
    letter-spacing: -0.025em;
    text-transform: none;
  }

  :global(.annotatable-text .markdown-heading-1) {
    font-size: 1.65em;
  }

  :global(.annotatable-text .markdown-heading-2) {
    font-size: 1.38em;
  }

  :global(.annotatable-text .markdown-heading-3),
  :global(.annotatable-text .markdown-heading-4),
  :global(.annotatable-text .markdown-heading-5),
  :global(.annotatable-text .markdown-heading-6) {
    font-size: 1.16em;
  }

  :global(.annotatable-text ul),
  :global(.annotatable-text ol) {
    margin: 0.9em 0 1.1em;
    padding-left: 1.45em;
  }

  :global(.annotatable-text li) {
    margin: 0.38em 0;
    padding-left: 0.18em;
  }

  :global(.annotatable-text li > ul),
  :global(.annotatable-text li > ol) {
    margin: 0.35em 0;
  }

  :global(.annotatable-text blockquote) {
    margin: 1.25em 0;
    border-left: 3px solid color-mix(in srgb, var(--body-text-color, #242424) 24%, transparent);
    padding: 0.08em 0 0.08em 1.15em;
    color: var(--body-text-color-subdued, #5f5f5f);
    font-style: italic;
  }

  :global(.annotatable-text a) {
    color: inherit;
    text-decoration-color: color-mix(in srgb, var(--color-accent, #f97316) 72%, transparent);
    text-decoration-thickness: 1.5px;
    text-underline-offset: 0.16em;
  }

  :global(.annotatable-text a:hover) {
    color: var(--color-accent, #ea580c);
  }

  :global(.annotatable-text :not(pre) > code) {
    border: 1px solid color-mix(in srgb, var(--border-color-primary, #e5e7eb) 80%, transparent);
    border-radius: 4px;
    padding: 0.13em 0.34em;
    background: color-mix(in srgb, var(--background-fill-secondary, #f4f3ef) 86%, transparent);
    font-family: var(--trace-font-code, monospace);
    font-size: 0.82em;
    letter-spacing: -0.01em;
  }

  :global(.annotatable-text .code-block),
  :global(.annotatable-text .oversized-content) {
    position: relative;
    max-width: 100%;
    overflow: auto;
    margin: 1.25em 0;
    border: 1px solid var(--border-color-primary, #e2e0da);
    border-radius: 8px;
    padding: 38px 18px 17px;
    background: color-mix(in srgb, var(--background-fill-secondary, #f5f4f0) 88%, var(--background-fill-primary, white));
    color: var(--body-text-color, #242424);
    tab-size: 2;
    white-space: pre;
    font-family: var(--trace-font-code, monospace);
    font-size: 13px;
    line-height: 1.62;
    letter-spacing: -0.012em;
  }

  :global(.annotatable-text .code-block::before) {
    position: absolute;
    top: 11px;
    left: 17px;
    color: var(--body-text-color-subdued, #6b7280);
    content: attr(data-language);
    font-family: var(--trace-font-ui, sans-serif);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  :global(.annotatable-text.format-code .code-block) {
    max-height: inherit;
    margin: 0;
    border: 0;
    border-radius: inherit;
    background: transparent;
  }

  :global(.annotatable-text table) {
    display: block;
    width: max-content;
    max-width: 100%;
    overflow-x: auto;
    margin: 1.3em 0;
    border-collapse: collapse;
    font-family: var(--trace-font-ui, sans-serif);
    font-size: 0.8em;
    line-height: 1.45;
  }

  :global(.annotatable-text th),
  :global(.annotatable-text td) {
    border-bottom: 1px solid var(--border-color-primary, #e5e7eb);
    padding: 8px 12px;
    text-align: left;
    vertical-align: top;
  }

  :global(.annotatable-text th) {
    font-weight: 700;
  }

  :global(.annotatable-text hr) {
    width: 42%;
    margin: 2em auto;
    border: 0;
    border-top: 1px solid var(--border-color-primary, #e5e7eb);
  }

  :global(.annotatable-text .markdown-image-reference) {
    border-radius: 4px;
    padding: 2px 5px;
    background: var(--background-fill-secondary, #f3f4f6);
    color: var(--body-text-color-subdued, #6b7280);
    font-family: var(--trace-font-ui, sans-serif);
    font-size: 0.78em;
  }

  :global(.annotatable-text .annotation-highlight) {
    display: inline;
    margin: 0;
    border: 0;
    border-bottom: 2px solid var(--annotation-color);
    border-radius: 2px;
    padding: 1px 0;
    background: color-mix(in srgb, var(--annotation-color) 24%, transparent);
    color: inherit;
    cursor: pointer;
    font: inherit;
    white-space: inherit;
    user-select: text;
  }

  :global(.annotatable-text .annotation-highlight:hover),
  :global(.annotatable-text .annotation-highlight:focus-visible) {
    background: color-mix(in srgb, var(--annotation-color) 38%, transparent);
    outline: 2px solid color-mix(in srgb, var(--annotation-color) 55%, transparent);
    outline-offset: 1px;
  }

  :global(.annotatable-text .hljs-comment),
  :global(.annotatable-text .hljs-quote) {
    color: #6e7781;
    font-style: italic;
  }

  :global(.annotatable-text .hljs-keyword),
  :global(.annotatable-text .hljs-selector-tag),
  :global(.annotatable-text .hljs-literal),
  :global(.annotatable-text .hljs-section) {
    color: #8250df;
  }

  :global(.annotatable-text .hljs-string),
  :global(.annotatable-text .hljs-regexp),
  :global(.annotatable-text .hljs-addition),
  :global(.annotatable-text .hljs-attribute) {
    color: #087c65;
  }

  :global(.annotatable-text .hljs-number),
  :global(.annotatable-text .hljs-symbol),
  :global(.annotatable-text .hljs-bullet) {
    color: #b35c00;
  }

  :global(.annotatable-text .hljs-title),
  :global(.annotatable-text .hljs-title.class_),
  :global(.annotatable-text .hljs-title.function_),
  :global(.annotatable-text .hljs-selector-id),
  :global(.annotatable-text .hljs-selector-class) {
    color: #0969da;
  }

  :global(.annotatable-text .hljs-attr),
  :global(.annotatable-text .hljs-variable),
  :global(.annotatable-text .hljs-template-variable) {
    color: #0550ae;
  }

  :global(.annotatable-text .hljs-built_in),
  :global(.annotatable-text .hljs-type),
  :global(.annotatable-text .hljs-meta) {
    color: #953800;
  }

  :global(.annotatable-text .hljs-deletion) {
    color: #cf222e;
  }

  :global(.annotatable-text .hljs-emphasis) {
    font-style: italic;
  }

  :global(.annotatable-text .hljs-strong) {
    font-weight: 700;
  }

  :global([data-theme="dark"] .annotatable-text .hljs-comment),
  :global([data-theme="dark"] .annotatable-text .hljs-quote) {
    color: #8b949e;
  }

  :global([data-theme="dark"] .annotatable-text .hljs-keyword),
  :global([data-theme="dark"] .annotatable-text .hljs-selector-tag),
  :global([data-theme="dark"] .annotatable-text .hljs-literal),
  :global([data-theme="dark"] .annotatable-text .hljs-section) {
    color: #d2a8ff;
  }

  :global([data-theme="dark"] .annotatable-text .hljs-string),
  :global([data-theme="dark"] .annotatable-text .hljs-regexp),
  :global([data-theme="dark"] .annotatable-text .hljs-addition),
  :global([data-theme="dark"] .annotatable-text .hljs-attribute) {
    color: #7ee787;
  }

  :global([data-theme="dark"] .annotatable-text .hljs-number),
  :global([data-theme="dark"] .annotatable-text .hljs-symbol),
  :global([data-theme="dark"] .annotatable-text .hljs-bullet) {
    color: #ffa657;
  }

  :global([data-theme="dark"] .annotatable-text .hljs-title),
  :global([data-theme="dark"] .annotatable-text .hljs-title.class_),
  :global([data-theme="dark"] .annotatable-text .hljs-title.function_),
  :global([data-theme="dark"] .annotatable-text .hljs-selector-id),
  :global([data-theme="dark"] .annotatable-text .hljs-selector-class) {
    color: #79c0ff;
  }

  :global([data-theme="dark"] .annotatable-text .hljs-attr),
  :global([data-theme="dark"] .annotatable-text .hljs-variable),
  :global([data-theme="dark"] .annotatable-text .hljs-template-variable) {
    color: #a5d6ff;
  }

  :global([data-theme="dark"] .annotatable-text .hljs-built_in),
  :global([data-theme="dark"] .annotatable-text .hljs-type),
  :global([data-theme="dark"] .annotatable-text .hljs-meta) {
    color: #ffa657;
  }

  :global([data-theme="dark"] .annotatable-text .hljs-deletion) {
    color: #ff7b72;
  }
</style>
