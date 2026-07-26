<script>
  import LoadingTrackio from "../components/LoadingTrackio.svelte";
  import TraceMessage from "../components/TraceMessage.svelte";
  import TraceToolCard from "../components/TraceToolCard.svelte";
  import {
    createTraceAnnotation,
    deleteTraceAnnotation,
    getTraceAnnotations,
    getTraceAnnotationTags,
    getTraces,
    getTraceSteps,
    updateTraceAnnotation,
  } from "../lib/api.js";
  import { markdownPlainText } from "../lib/contentRendering.js";
  import {
    annotationColor,
    buildTraceTimeline,
    finalAssistantText,
    textFromContent,
  } from "../lib/traceUtils.js";

  let {
    project = null,
    selectedRuns = [],
    mutationAllowed = false,
  } = $props();

  const PAGE_SIZE = 50;

  let loading = $state(false);
  let search = $state("");
  let sortBy = $state("request_time_desc");
  let stepFilter = $state("all");
  let page = $state(0);
  let selectedTraceId = $state(null);
  let deepLinkedTraceId = $state(null);
  let traces = $state([]);
  let annotations = $state([]);
  let availableTags = $state([]);
  let selectedTag = $state(null);
  let availableSteps = $state([]);
  let totalCount = $state(0);
  let loadRequestId = 0;
  let summaryRequestId = 0;
  let annotationEditor = $state(null);
  let annotationSaving = $state(false);
  let annotationError = $state("");
  let annotationPanelOpen = $state(false);

  function runsKey(runs) {
    return runs.map((run) => `${run.id || ""}:${run.name || ""}`).join("|");
  }

  function syncTraceUrl(traceId) {
    const url = new URL(window.location.href);
    if (traceId) url.searchParams.set("trace", traceId);
    else url.searchParams.delete("trace");
    window.history.replaceState(window.history.state, "", url);
  }

  function selectTrace(traceId) {
    selectedTraceId = traceId;
    selectedTag = null;
    annotationEditor = null;
    annotationPanelOpen = false;
    syncTraceUrl(traceId);
  }

  function normalizeTrace(trace, runLabel) {
    const messages = Array.isArray(trace.messages) ? trace.messages : [];
    const firstUser = messages.find((message) => message?.role === "user");
    const request =
      markdownPlainText(textFromContent(firstUser?.content)) || "(no user message)";
    const preview =
      markdownPlainText(finalAssistantText(messages)) || "(no assistant response)";
    const toolCount = messages.reduce(
      (count, message) => count + (message?.tool_calls?.length || 0),
      0,
    );
    return {
      ...trace,
      run: trace.run || runLabel,
      request,
      preview,
      toolCount,
      status: trace.metadata?.status || "complete",
    };
  }

  function mergeSortedTraces(items, sort) {
    return [...items].sort((left, right) => {
      switch (sort) {
        case "step_asc":
          return (left.step ?? 0) - (right.step ?? 0);
        case "step_desc":
          return (right.step ?? 0) - (left.step ?? 0);
        case "request_time_asc":
          return String(left.timestamp || "").localeCompare(
            String(right.timestamp || ""),
          );
        case "request_time_desc":
        default:
          return String(right.timestamp || "").localeCompare(
            String(left.timestamp || ""),
          );
      }
    });
  }

  async function loadSummary() {
    const requestId = ++summaryRequestId;
    if (!project || selectedRuns.length === 0) {
      availableSteps = [];
      totalCount = 0;
      return;
    }
    try {
      const results = await Promise.all(
        selectedRuns.map((run) => getTraceSteps(project, run)),
      );
      if (requestId !== summaryRequestId) return;
      const merged = new Map();
      let total = 0;
      for (const result of results) {
        total += result?.total || 0;
        for (const entry of result?.steps || []) {
          merged.set(entry.step, (merged.get(entry.step) || 0) + entry.count);
        }
      }
      availableSteps = [...merged.entries()]
        .map(([step, count]) => ({ step, count }))
        .sort((left, right) => (left.step ?? 0) - (right.step ?? 0));
      totalCount = total;
    } catch (error) {
      if (requestId !== summaryRequestId) return;
      console.error("Failed to load trace summary:", error);
      availableSteps = [];
      totalCount = 0;
    }
  }

  async function loadTraces(searchQuery, sort, stepValue, currentPage) {
    const requestId = ++loadRequestId;
    if (!project || selectedRuns.length === 0) {
      traces = [];
      annotations = [];
      selectedTraceId = null;
      return;
    }

    loading = true;
    try {
      const stepNum = stepValue === "all" ? null : Number(stepValue);
      const offset = currentPage * PAGE_SIZE;
      const isSingleRun = selectedRuns.length === 1;
      const perRunLimit = isSingleRun ? PAGE_SIZE : offset + PAGE_SIZE;
      const perRunOffset = isSingleRun ? offset : 0;
      const batches = await Promise.all(
        selectedRuns.map(async (run) => {
          const runTraces = await getTraces(project, run, {
            search: searchQuery,
            sort,
            step: stepNum,
            limit: perRunLimit,
            offset: perRunOffset,
          });
          return runTraces.map((trace) => normalizeTrace(trace, run.name));
        }),
      );
      if (requestId !== loadRequestId) return;
      let merged = mergeSortedTraces(batches.flat(), sort);
      if (!isSingleRun) merged = merged.slice(offset, offset + PAGE_SIZE);
      if (
        deepLinkedTraceId &&
        !merged.some((trace) => trace.id === deepLinkedTraceId)
      ) {
        const linkedBatches = await Promise.all(
          selectedRuns.map(async (run) => {
            const linkedTraces = await getTraces(project, run, {
              search: deepLinkedTraceId,
              sort,
              limit: PAGE_SIZE,
              offset: 0,
            });
            return linkedTraces.map((trace) => normalizeTrace(trace, run.name));
          }),
        );
        if (requestId !== loadRequestId) return;
        const linkedTrace = linkedBatches
          .flat()
          .find((trace) => trace.id === deepLinkedTraceId);
        if (linkedTrace) merged = [linkedTrace, ...merged];
      }
      traces = merged;
      if (
        deepLinkedTraceId &&
        traces.some((trace) => trace.id === deepLinkedTraceId)
      ) {
        selectedTraceId = deepLinkedTraceId;
      } else if (!traces.some((trace) => trace.id === selectedTraceId)) {
        selectedTraceId = traces[0]?.id ?? null;
        syncTraceUrl(selectedTraceId);
      }
      deepLinkedTraceId = null;
      const traceIds = traces.map((trace) => trace.id);
      const [nextAnnotations, nextTags] = await Promise.all([
        getTraceAnnotations(project, traceIds),
        getTraceAnnotationTags(project),
      ]);
      if (requestId !== loadRequestId) return;
      annotations = nextAnnotations || [];
      availableTags = nextTags || [];
      if (
        selectedTag &&
        !availableTags.some((entry) => entry.tag === selectedTag)
      ) {
        selectedTag = null;
      }
    } catch (error) {
      if (requestId !== loadRequestId) return;
      console.error("Failed to load traces:", error);
      traces = [];
      annotations = [];
    } finally {
      if (requestId === loadRequestId) loading = false;
    }
  }

  let lastScopeKey = "";
  let lastSearch = "";
  let lastSort = "";
  let lastStep = "all";

  $effect(() => {
    const scopeKey = `${project || ""}::${runsKey(selectedRuns)}`;
    if (scopeKey !== lastScopeKey) {
      lastScopeKey = scopeKey;
      page = 0;
      stepFilter = "all";
      selectedTraceId = null;
      traces = [];
      annotations = [];
      annotationEditor = null;
      deepLinkedTraceId = new URL(window.location.href).searchParams.get(
        "trace",
      );
      loadSummary();
    }
  });

  $effect(() => {
    project;
    runsKey(selectedRuns);
    const trimmed = search.trim();
    if (
      trimmed !== lastSearch ||
      sortBy !== lastSort ||
      stepFilter !== lastStep
    ) {
      if (
        lastSearch !== "" ||
        trimmed !== "" ||
        sortBy !== lastSort ||
        stepFilter !== lastStep
      ) {
        page = 0;
      }
      lastSearch = trimmed;
      lastSort = sortBy;
      lastStep = stepFilter;
    }

    const timeout = setTimeout(() => {
      loadTraces(trimmed, sortBy, stepFilter, page);
    }, 150);
    return () => clearTimeout(timeout);
  });

  let selectedTrace = $derived(
    traces.find((trace) => trace.id === selectedTraceId) ?? null,
  );
  let selectedAnnotations = $derived(
    annotations.filter(
      (annotation) => annotation.trace_id === selectedTraceId,
    ),
  );
  let visibleAnnotations = $derived(
    selectedTag
      ? selectedAnnotations.filter((annotation) =>
          annotation.tags?.includes(selectedTag),
        )
      : selectedAnnotations,
  );
  let selectedTagEntries = $derived.by(() => {
    const counts = new Map();
    selectedAnnotations.forEach((annotation) => {
      annotation.tags?.forEach((tag) => {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      });
    });
    return [...counts]
      .map(([tag, count]) => ({ tag, count }))
      .sort((left, right) => left.tag.localeCompare(right.tag));
  });
  let selectedTimeline = $derived(
    selectedTrace ? buildTraceTimeline(selectedTrace.messages || []) : [],
  );
  let activeTotal = $derived.by(() => {
    if (stepFilter === "all") return totalCount;
    const stepNum = Number(stepFilter);
    const entry = availableSteps.find((item) => item.step === stepNum);
    return entry?.count || 0;
  });
  let totalPages = $derived(
    Math.max(1, Math.ceil(activeTotal / PAGE_SIZE)),
  );

  function annotationCount(traceId) {
    return annotations.filter((annotation) => annotation.trace_id === traceId)
      .length;
  }

  function formatRelativeTime(timestamp) {
    if (!timestamp) return "—";
    const then = new Date(timestamp);
    if (Number.isNaN(then.getTime())) return timestamp;
    const diffSeconds = Math.max(
      0,
      Math.round((Date.now() - then.getTime()) / 1000),
    );
    if (diffSeconds < 5) return "just now";
    if (diffSeconds < 60) return `${diffSeconds}s ago`;
    const minutes = Math.round(diffSeconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.round(hours / 24);
    if (days < 30) return `${days}d ago`;
    return then.toLocaleDateString();
  }

  function publicTraceId(id) {
    if (!id) return "";
    const parts = String(id).split(":");
    if (parts.length >= 4) {
      const logId = parts[1];
      const index = parts[parts.length - 1];
      return index !== "" && !Number.isNaN(Number(index))
        ? `${logId}:${index}`
        : logId;
    }
    return String(id);
  }

  function shortRun(run) {
    if (!run) return "—";
    return run.length > 18 ? `${run.slice(0, 8)}…${run.slice(-6)}` : run;
  }

  function editorPosition(rect) {
    const width = 360;
    const height = 330;
    const left = Math.max(
      12,
      Math.min(rect.left, window.innerWidth - width - 12),
    );
    const below = rect.bottom + 10;
    const top =
      below + height < window.innerHeight
        ? below
        : Math.max(12, rect.top - height - 10);
    return `left: ${left}px; top: ${top}px; width: ${width}px`;
  }

  function openSelectionEditor(selection) {
    annotationError = "";
    annotationEditor = {
      mode: "create",
      ...selection,
      note: "",
      tagsText: "",
    };
  }

  function openAnnotationEditor(annotation, rect) {
    window.getSelection()?.removeAllRanges();
    annotationError = "";
    annotationEditor = {
      mode: "edit",
      annotation,
      rect,
      note: annotation.note || "",
      tagsText: (annotation.tags || []).join(", "),
    };
  }

  function closeAnnotationEditor() {
    annotationEditor = null;
    annotationError = "";
    window.getSelection()?.removeAllRanges();
  }

  function parseTags(value) {
    const tags = [];
    const seen = new Set();
    value
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean)
      .forEach((tag) => {
        const key = tag.toLocaleLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        tags.push(tag);
      });
    return tags;
  }

  async function saveAnnotation() {
    if (!annotationEditor || !selectedTrace || !mutationAllowed) return;
    const note = annotationEditor.note.trim();
    const tags = parseTags(annotationEditor.tagsText);
    if (!note && !tags.length) {
      annotationError = "Add a note or at least one tag.";
      return;
    }
    annotationSaving = true;
    annotationError = "";
    try {
      if (annotationEditor.mode === "create") {
        const created = await createTraceAnnotation(project, {
          traceId: selectedTrace.id,
          messageIndex: annotationEditor.messageIndex,
          contentTarget: annotationEditor.contentTarget,
          startOffset: annotationEditor.startOffset,
          endOffset: annotationEditor.endOffset,
          selectedText: annotationEditor.selectedText,
          prefix: annotationEditor.prefix,
          suffix: annotationEditor.suffix,
          note,
          tags,
        });
        annotations = [...annotations, created];
      } else {
        const updated = await updateTraceAnnotation(
          project,
          annotationEditor.annotation.id,
          note,
          tags,
        );
        annotations = annotations.map((annotation) =>
          annotation.id === updated.id ? updated : annotation,
        );
      }
      availableTags = await getTraceAnnotationTags(project);
      closeAnnotationEditor();
    } catch (error) {
      annotationError = error?.message || "Failed to save annotation.";
    } finally {
      annotationSaving = false;
    }
  }

  async function removeAnnotation(annotation) {
    if (!mutationAllowed || !annotation) return;
    annotationSaving = true;
    annotationError = "";
    try {
      await deleteTraceAnnotation(project, annotation.id);
      annotations = annotations.filter((item) => item.id !== annotation.id);
      availableTags = await getTraceAnnotationTags(project);
      closeAnnotationEditor();
    } catch (error) {
      annotationError = error?.message || "Failed to delete annotation.";
    } finally {
      annotationSaving = false;
    }
  }

  function focusAnnotation(annotation) {
    const target = `${annotation.message_index}:${annotation.content_target}`;
    const element = document.querySelector(
      `[data-annotation-target="${CSS.escape(target)}"]`,
    );
    element?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function gotoPrev() {
    if (page > 0) page -= 1;
  }

  function gotoNext() {
    if (page < totalPages - 1) page += 1;
  }

  async function copyTraceId() {
    if (!selectedTrace) return;
    await navigator.clipboard.writeText(publicTraceId(selectedTrace.id));
  }

  async function copyTraceLink() {
    if (!selectedTrace) return;
    const url = new URL(window.location.href);
    url.searchParams.set("trace", selectedTrace.id);
    await navigator.clipboard.writeText(url.toString());
  }

  function metadataEntries(trace) {
    return Object.entries(trace?.metadata || {}).filter(
      ([key]) => !["label", "status"].includes(key),
    );
  }

  function formatMetadataValue(value) {
    if (value == null) return "—";
    if (["string", "number", "boolean"].includes(typeof value)) {
      return String(value);
    }
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
</script>

<div class="traces-page">
  {#if !project}
    <div class="empty-state">
      <h2>Select a project</h2>
      <p>Pick a project to inspect agent traces.</p>
    </div>
  {:else if selectedRuns.length === 0}
    <div class="empty-state">
      <h2>No runs selected</h2>
      <p>Select one or more runs in the sidebar to inspect their traces.</p>
    </div>
  {:else}
    <div class="toolbar">
      <div class="search-wrap">
        <input
          type="search"
          bind:value={search}
          placeholder="Search messages, tools, metadata, and tags"
          aria-label="Search traces"
        />
      </div>
      <label class="filter-wrap">
        <span>Turn</span>
        <select bind:value={stepFilter}>
          <option value="all">All ({totalCount})</option>
          {#each availableSteps as entry}
            <option value={String(entry.step)}>Turn {entry.step + 1} ({entry.count})</option>
          {/each}
        </select>
      </label>
      <label class="filter-wrap">
        <span>Sort</span>
        <select bind:value={sortBy}>
          <option value="request_time_desc">Newest</option>
          <option value="request_time_asc">Oldest</option>
          <option value="step_desc">Turn descending</option>
          <option value="step_asc">Turn ascending</option>
        </select>
      </label>
      <div class="count">{activeTotal} trace{activeTotal === 1 ? "" : "s"}</div>
    </div>

    {#if loading && traces.length === 0}
      <LoadingTrackio />
    {:else if traces.length === 0}
      <div class="empty-state">
        <h2>No traces match the current filters</h2>
        <p>Try a different search, turn, or run selection.</p>
      </div>
    {:else}
      <div class:dim={loading} class="trace-workspace">
        <aside class="trace-list" aria-label="Trace list">
          <div class="trace-list-scroll">
            {#each traces as trace (trace.id)}
              <button
                type="button"
                class:active={trace.id === selectedTraceId}
                class="trace-list-item"
                onclick={() => selectTrace(trace.id)}
              >
                <div class="trace-list-heading">
                  <span>Turn {(trace.step ?? 0) + 1}</span>
                  <time>{formatRelativeTime(trace.timestamp)}</time>
                </div>
                <strong>{trace.request}</strong>
                <p>{trace.preview}</p>
                <div class="trace-list-meta">
                  <span title={trace.run}>{shortRun(trace.run)}</span>
                  {#if trace.toolCount}<span>{trace.toolCount} tool{trace.toolCount === 1 ? "" : "s"}</span>{/if}
                  {#if annotationCount(trace.id)}<span class="annotation-count">{annotationCount(trace.id)} note{annotationCount(trace.id) === 1 ? "" : "s"}</span>{/if}
                </div>
              </button>
            {/each}
          </div>
          <div class="pagination">
            <button type="button" onclick={gotoPrev} disabled={page === 0 || loading}>←</button>
            <span>{page + 1} / {totalPages}</span>
            <button type="button" onclick={gotoNext} disabled={page >= totalPages - 1 || loading}>→</button>
          </div>
        </aside>

        <main class="trace-inspector">
          {#if selectedTrace}
            <header class="inspector-header">
              <div class="inspector-header-inner">
                <div class="inspector-title">
                  <div>
                    <span class="eyebrow">Turn {(selectedTrace.step ?? 0) + 1}</span>
                    <h2>{selectedTrace.request}</h2>
                  </div>
                  <div class="inspector-actions">
                    <button type="button" class="copy-button" onclick={copyTraceLink}>Copy link</button>
                    <button type="button" class="copy-button" onclick={copyTraceId}>Copy trace ID</button>
                  </div>
                </div>
                <div class="inspector-chips">
                  <span class={`status status-${selectedTrace.status}`}>{selectedTrace.status}</span>
                  {#if selectedTrace.metadata?.provider}<span>{selectedTrace.metadata.provider}</span>{/if}
                  {#if selectedTrace.metadata?.model}<span>{selectedTrace.metadata.model}</span>{/if}
                  <span>{selectedTrace.toolCount} tool{selectedTrace.toolCount === 1 ? "" : "s"}</span>
                  <span>{selectedAnnotations.length} annotation{selectedAnnotations.length === 1 ? "" : "s"}</span>
                  <button
                    type="button"
                    class="annotation-toggle"
                    onclick={() => (annotationPanelOpen = true)}
                  >Review annotations</button>
                </div>
                <details class="trace-metadata">
                  <summary>Trace details</summary>
                  <dl>
                    <div><dt>Trace ID</dt><dd>{publicTraceId(selectedTrace.id)}</dd></div>
                    <div><dt>Run</dt><dd>{selectedTrace.run}</dd></div>
                    <div><dt>Timestamp</dt><dd>{selectedTrace.timestamp || "—"}</dd></div>
                    {#each metadataEntries(selectedTrace) as [key, value]}
                      <div><dt>{key}</dt><dd>{formatMetadataValue(value)}</dd></div>
                    {/each}
                  </dl>
                </details>
              </div>
            </header>

            <div class="timeline">
              {#each selectedTimeline as entry, timelineIndex (`${entry.kind}:${entry.messageIndex ?? entry.callMessageIndex}:${timelineIndex}`)}
                {#if entry.kind === "tool"}
                  <TraceToolCard
                    step={entry}
                    annotations={selectedAnnotations}
                    onSelect={openSelectionEditor}
                    onAnnotationClick={openAnnotationEditor}
                  />
                {:else}
                  <TraceMessage
                    message={entry.message}
                    messageIndex={entry.messageIndex}
                    annotations={selectedAnnotations}
                    onSelect={openSelectionEditor}
                    onAnnotationClick={openAnnotationEditor}
                  />
                {/if}
              {/each}
            </div>
          {/if}
        </main>

        <aside class:open={annotationPanelOpen} class="annotations-panel">
          <header>
            <div>
              <span class="eyebrow">Review</span>
              <h3>Annotations</h3>
            </div>
            <div class="panel-header-actions">
              <span class="panel-count">{selectedAnnotations.length}</span>
              <button
                type="button"
                class="close-annotations"
                aria-label="Close annotations"
                onclick={() => (annotationPanelOpen = false)}
              >×</button>
            </div>
          </header>
          {#if selectedTagEntries.length}
            <div class="tag-filters" aria-label="Filter annotations by tag">
              <button
                type="button"
                class:active={!selectedTag}
                onclick={() => (selectedTag = null)}
              >All</button>
              {#each selectedTagEntries as entry}
                <button
                  type="button"
                  class:active={selectedTag === entry.tag}
                  onclick={() => (selectedTag = entry.tag)}
                >{entry.tag} <span>{entry.count}</span></button>
              {/each}
            </div>
          {/if}
          <p class="annotation-help">
            Select text in a message, tool input, or result to add a note.
          </p>
          {#if !mutationAllowed}
            <p class="write-warning">Sign in with Hugging Face to create or edit annotations.</p>
          {/if}
          <div class="annotation-list">
            {#each visibleAnnotations as annotation (annotation.id)}
              <article
                class="annotation-card"
                style={`--annotation-color: ${annotationColor(annotation)}`}
              >
                <button type="button" class="annotation-main" onclick={() => focusAnnotation(annotation)}>
                  <q>{annotation.selected_text}</q>
                  {#if annotation.note}<p>{annotation.note}</p>{/if}
                </button>
                <div class="annotation-card-footer">
                  <div class="annotation-tags">
                    {#each annotation.tags || [] as tag}<span>{tag}</span>{/each}
                  </div>
                  {#if mutationAllowed}
                    <button
                      type="button"
                      class="edit-annotation"
                      onclick={(event) =>
                        openAnnotationEditor(
                          annotation,
                          event.currentTarget.getBoundingClientRect(),
                        )}
                    >Edit</button>
                  {/if}
                </div>
              </article>
            {/each}
            {#if !visibleAnnotations.length}
              <div class="annotation-empty">No annotations for this trace{selectedTag ? ` tagged “${selectedTag}”` : ""}.</div>
            {/if}
          </div>
        </aside>
      </div>
    {/if}
  {/if}
</div>

{#if annotationEditor}
  <div
    class="annotation-popover"
    style={editorPosition(annotationEditor.rect)}
    role="dialog"
    aria-label={annotationEditor.mode === "create" ? "Add annotation" : "Edit annotation"}
  >
    <div class="popover-header">
      <strong>{annotationEditor.mode === "create" ? "Add annotation" : "Edit annotation"}</strong>
      <button type="button" aria-label="Close" onclick={closeAnnotationEditor}>×</button>
    </div>
    <q>{annotationEditor.selectedText || annotationEditor.annotation?.selected_text}</q>
    {#if mutationAllowed}
      <label>
        <span>Note</span>
        <textarea bind:value={annotationEditor.note} rows="4" placeholder="What should a reviewer know?"></textarea>
      </label>
      <label>
        <span>Tags</span>
        <input
          type="text"
          bind:value={annotationEditor.tagsText}
          placeholder="bug, evidence, important"
          list="trace-annotation-tags"
        />
        <datalist id="trace-annotation-tags">
          {#each availableTags as entry}<option value={entry.tag}></option>{/each}
        </datalist>
      </label>
      {#if annotationError}<p class="popover-error">{annotationError}</p>{/if}
      <div class="popover-actions">
        {#if annotationEditor.mode === "edit"}
          <button
            type="button"
            class="delete-button"
            disabled={annotationSaving}
            onclick={() => removeAnnotation(annotationEditor.annotation)}
          >Delete</button>
        {/if}
        <span></span>
        <button type="button" disabled={annotationSaving} onclick={closeAnnotationEditor}>Cancel</button>
        <button type="button" class="save-button" disabled={annotationSaving} onclick={saveAnnotation}>
          {annotationSaving ? "Saving…" : "Save"}
        </button>
      </div>
    {:else}
      <p class="write-warning">Sign in with Hugging Face using the sidebar before adding annotations.</p>
    {/if}
  </div>
{/if}

<style>
  .traces-page {
    --trace-font-ui: Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    --trace-font-reading: Charter, "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
    --trace-font-code: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
    display: flex;
    flex: 1;
    min-width: 0;
    min-height: 0;
    flex-direction: column;
    padding: 18px 20px 20px;
    background: var(--background-fill-primary, white);
    font-family: var(--trace-font-ui);
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 14px;
  }

  .search-wrap {
    flex: 1;
  }

  input,
  textarea,
  select,
  button {
    font: inherit;
  }

  .search-wrap input,
  .filter-wrap select {
    width: 100%;
    min-height: 40px;
    border: 1px solid var(--border-color-primary, #dedcd6);
    border-radius: 7px;
    padding: 9px 12px;
    background: var(--background-fill-primary, white);
    color: var(--body-text-color, #242424);
    font-size: 13px;
    outline: none;
  }

  .search-wrap input:focus,
  .filter-wrap select:focus {
    border-color: color-mix(in srgb, var(--color-accent, #f97316) 58%, var(--border-color-primary, #dedcd6));
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-accent, #f97316) 10%, transparent);
  }

  .filter-wrap {
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--body-text-color-subdued, #626262);
    font-size: 11px;
    font-weight: 650;
    white-space: nowrap;
  }

  .count {
    color: var(--body-text-color-subdued, #626262);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .trace-workspace {
    position: relative;
    display: grid;
    grid-template-columns: clamp(320px, 20vw, 400px) minmax(540px, 1fr) clamp(290px, 18vw, 360px);
    flex: 1;
    min-height: 0;
    overflow: hidden;
    border: 1px solid var(--border-color-primary, #dedcd6);
    border-radius: 10px;
    background: var(--background-fill-primary, white);
    transition: opacity 0.15s ease;
  }

  .trace-workspace.dim {
    opacity: 0.62;
  }

  .trace-list,
  .annotations-panel {
    display: flex;
    min-width: 0;
    min-height: 0;
    flex-direction: column;
    background: color-mix(in srgb, var(--background-fill-secondary, #f8fafc) 74%, var(--background-fill-primary, white));
  }

  .trace-list {
    border-right: 1px solid var(--border-color-primary, #e5e7eb);
  }

  .trace-list-scroll {
    flex: 1;
    overflow-y: auto;
  }

  .trace-list-item {
    display: block;
    width: 100%;
    border: 0;
    border-bottom: 1px solid color-mix(in srgb, var(--border-color-primary, #e5e7eb) 76%, transparent);
    padding: 15px 16px 14px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    text-align: left;
  }

  .trace-list-item:hover {
    background: color-mix(in srgb, var(--color-accent, #f97316) 4%, transparent);
  }

  .trace-list-item.active {
    background: color-mix(in srgb, var(--color-accent, #f97316) 8%, transparent);
    box-shadow: inset 3px 0 var(--color-accent, #f97316);
  }

  .trace-list-heading,
  .trace-list-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--body-text-color-subdued, #686868);
    font-size: 10px;
    font-variant-numeric: tabular-nums;
  }

  .trace-list-heading {
    justify-content: space-between;
    margin-bottom: 7px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.085em;
  }

  .trace-list-item strong,
  .trace-list-item p {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
  }

  .trace-list-item strong {
    margin-bottom: 5px;
    color: var(--body-text-color, #242424);
    -webkit-line-clamp: 2;
    font-size: 13px;
    font-weight: 690;
    line-height: 1.42;
    letter-spacing: -0.008em;
  }

  .trace-list-item p {
    margin-bottom: 10px;
    color: var(--body-text-color-subdued, #626262);
    -webkit-line-clamp: 2;
    font-size: 12px;
    line-height: 1.48;
  }

  .trace-list-meta {
    flex-wrap: wrap;
  }

  .trace-list-meta span:not(:last-child)::after {
    margin-left: 8px;
    content: "·";
  }

  .annotation-count {
    color: var(--primary-600, #2563eb);
    font-weight: 650;
  }

  .pagination {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    border-top: 1px solid var(--border-color-primary, #dedcd6);
    padding: 10px;
    color: var(--body-text-color-subdued, #626262);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .pagination button,
  .copy-button,
  .tag-filters button,
  .edit-annotation,
  .popover-actions button,
  .popover-header button {
    border: 1px solid var(--border-color-primary, #dedcd6);
    border-radius: 6px;
    padding: 6px 9px;
    background: var(--background-fill-primary, white);
    color: var(--body-text-color, #242424);
    cursor: pointer;
  }

  .pagination button:hover,
  .copy-button:hover,
  .tag-filters button:hover,
  .edit-annotation:hover,
  .popover-actions button:hover {
    border-color: color-mix(in srgb, var(--body-text-color, #242424) 24%, var(--border-color-primary, #dedcd6));
    background: var(--background-fill-secondary, #f8fafc);
  }

  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .trace-inspector {
    min-width: 0;
    overflow-y: auto;
    background: color-mix(in srgb, var(--background-fill-primary, white) 96%, #f7f4ee);
    scrollbar-gutter: stable;
  }

  .inspector-header {
    position: sticky;
    z-index: 4;
    top: 0;
    border-bottom: 1px solid color-mix(in srgb, var(--border-color-primary, #dedcd6) 78%, transparent);
    background: color-mix(in srgb, var(--background-fill-primary, white) 95%, transparent);
    backdrop-filter: blur(14px);
  }

  .inspector-header-inner {
    width: min(100%, 1040px);
    margin: 0 auto;
    padding: 20px clamp(22px, 3vw, 42px) 15px;
  }

  .inspector-title {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 24px;
  }

  .eyebrow {
    display: block;
    margin-bottom: 6px;
    color: var(--body-text-color-subdued, #626262);
    font-size: 10px;
    font-weight: 750;
    text-transform: uppercase;
    letter-spacing: 0.115em;
  }

  .inspector-title h2 {
    display: -webkit-box;
    max-width: 72ch;
    overflow: hidden;
    color: var(--body-text-color, #242424);
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    font-size: clamp(18px, 1.25vw, 22px);
    font-weight: 720;
    line-height: 1.32;
    letter-spacing: -0.022em;
  }

  .inspector-actions {
    display: flex;
    flex: none;
    gap: 6px;
  }

  .copy-button {
    color: var(--body-text-color-subdued, #626262);
    font-size: 10px;
    font-weight: 650;
    white-space: nowrap;
  }

  .inspector-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 13px;
  }

  .inspector-chips span,
  .annotation-toggle {
    border: 1px solid var(--border-color-primary, #dedcd6);
    border-radius: 999px;
    padding: 4px 8px;
    background: var(--background-fill-primary, white);
    color: var(--body-text-color-subdued, #626262);
    font-size: 10px;
    line-height: 1;
  }

  .annotation-toggle {
    display: none;
    cursor: pointer;
  }

  .inspector-chips .status {
    color: #15803d;
    font-weight: 700;
  }

  .inspector-chips .status-error,
  .inspector-chips .status-failed {
    color: #dc2626;
  }

  .trace-metadata {
    margin-top: 12px;
    color: var(--body-text-color-subdued, #626262);
    font-size: 11px;
  }

  .trace-metadata summary {
    cursor: pointer;
    font-weight: 650;
  }

  .trace-metadata dl {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px 16px;
    margin-top: 8px;
  }

  .trace-metadata dl div {
    min-width: 0;
  }

  .trace-metadata dt {
    font-weight: 650;
  }

  .trace-metadata dd {
    overflow: hidden;
    margin: 2px 0 0;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .timeline {
    display: flex;
    width: min(100%, 1040px);
    margin: 0 auto;
    flex-direction: column;
    gap: 13px;
    padding: 13px clamp(22px, 3vw, 42px) 72px;
  }

  .annotations-panel {
    border-left: 1px solid var(--border-color-primary, #dedcd6);
    padding: 18px 16px;
    overflow-y: auto;
    scrollbar-gutter: stable;
  }

  .annotations-panel > header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 14px;
  }

  .annotations-panel h3 {
    color: var(--body-text-color, #242424);
    font-size: 16px;
    letter-spacing: -0.015em;
  }

  .panel-header-actions {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .panel-count {
    display: grid;
    place-items: center;
    min-width: 24px;
    height: 24px;
    border-radius: 999px;
    background: var(--background-fill-primary, white);
    color: var(--body-text-color-subdued, #6b7280);
    font-size: 11px;
  }

  .close-annotations {
    display: none;
    border: 0;
    background: transparent;
    color: var(--body-text-color-subdued, #6b7280);
    cursor: pointer;
    font-size: 20px;
  }

  .tag-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 14px;
  }

  .tag-filters button {
    padding: 4px 8px;
    font-size: 10px;
  }

  .tag-filters button.active {
    border-color: var(--primary-500, #2563eb);
    color: var(--primary-600, #2563eb);
  }

  .tag-filters button span {
    opacity: 0.65;
  }

  .annotation-help,
  .write-warning,
  .annotation-empty {
    margin-bottom: 14px;
    color: var(--body-text-color-subdued, #626262);
    font-size: 12px;
    line-height: 1.55;
  }

  .write-warning {
    border-radius: 5px;
    padding: 8px;
    background: color-mix(in srgb, #f59e0b 12%, transparent);
    color: #b45309;
  }

  .annotation-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .annotation-card {
    border: 1px solid var(--border-color-primary, #dedcd6);
    border-left: 3px solid var(--annotation-color);
    border-radius: 7px;
    background: var(--background-fill-primary, white);
  }

  .annotation-main {
    display: block;
    width: 100%;
    border: 0;
    padding: 11px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    text-align: left;
  }

  .annotation-main q {
    display: -webkit-box;
    overflow: hidden;
    margin-bottom: 7px;
    color: var(--body-text-color-subdued, #626262);
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    font-family: var(--trace-font-reading);
    font-size: 12px;
    font-style: italic;
    line-height: 1.45;
  }

  .annotation-main p {
    color: var(--body-text-color, #242424);
    font-size: 12px;
    line-height: 1.5;
  }

  .annotation-card-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    border-top: 1px solid var(--border-color-primary, #e5e7eb);
    padding: 6px 8px;
  }

  .annotation-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .annotation-tags span {
    border-radius: 999px;
    padding: 2px 5px;
    background: color-mix(in srgb, var(--annotation-color) 14%, transparent);
    color: var(--body-text-color, #1f2937);
    font-size: 9px;
  }

  .edit-annotation {
    padding: 2px 5px;
    font-size: 9px;
  }

  .annotation-popover {
    position: fixed;
    z-index: 1000;
    border: 1px solid var(--border-color-primary, #d1d5db);
    border-radius: 10px;
    padding: 15px;
    background: var(--background-fill-primary, white);
    color: var(--body-text-color, #242424);
    font-family: var(--trace-font-ui);
    box-shadow: 0 20px 55px rgb(0 0 0 / 20%);
  }

  .popover-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }

  .popover-header button {
    border: 0;
    padding: 0 4px;
    font-size: 20px;
  }

  .annotation-popover > q {
    display: -webkit-box;
    overflow: hidden;
    margin-bottom: 10px;
    color: var(--body-text-color-subdued, #6b7280);
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    font-size: 11px;
    font-style: italic;
  }

  .annotation-popover label {
    display: block;
    margin-top: 8px;
  }

  .annotation-popover label > span {
    display: block;
    margin-bottom: 4px;
    color: var(--body-text-color-subdued, #6b7280);
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .annotation-popover textarea,
  .annotation-popover input {
    width: 100%;
    border: 1px solid var(--border-color-primary, #d1d5db);
    border-radius: 5px;
    padding: 7px 8px;
    background: var(--background-fill-primary, white);
    color: var(--body-text-color, #1f2937);
    resize: vertical;
  }

  .popover-error {
    margin-top: 8px;
    color: #dc2626;
    font-size: 11px;
  }

  .popover-actions {
    display: grid;
    grid-template-columns: max-content 1fr max-content max-content;
    gap: 6px;
    margin-top: 10px;
  }

  .popover-actions .save-button {
    border-color: var(--primary-700, #1d4ed8);
    background: var(--primary-700, #1d4ed8);
    color: white;
  }

  .popover-actions .save-button:hover:not(:disabled) {
    border-color: var(--primary-800, #1e40af);
    background: var(--primary-800, #1e40af);
    color: white;
  }

  .popover-actions .save-button:focus-visible {
    outline: 3px solid color-mix(in srgb, var(--primary-300, #93c5fd) 60%, transparent);
    outline-offset: 2px;
  }

  .popover-actions .delete-button {
    border-color: color-mix(in srgb, #dc2626 30%, transparent);
    color: #dc2626;
  }

  .empty-state {
    max-width: 640px;
    padding: 40px 24px;
    color: var(--body-text-color, #1f2937);
  }

  .empty-state h2 {
    margin-bottom: 8px;
    font-size: 20px;
  }

  .empty-state p {
    color: var(--body-text-color-subdued, #6b7280);
  }

  @media (max-width: 1500px) {
    .trace-workspace {
      grid-template-columns: minmax(290px, 340px) minmax(460px, 1fr);
    }

    .annotation-toggle {
      display: inline-flex;
      align-items: center;
    }

    .annotations-panel {
      position: absolute;
      z-index: 20;
      top: 0;
      right: 0;
      bottom: 0;
      display: none;
      width: min(340px, 90%);
      box-shadow: -16px 0 40px rgb(0 0 0 / 18%);
    }

    .annotations-panel.open {
      display: flex;
    }

    .close-annotations {
      display: block;
    }
  }

  @media (max-width: 1050px) {
    .traces-page {
      padding: 12px;
    }

    .toolbar {
      flex-wrap: wrap;
    }

    .search-wrap {
      flex-basis: 100%;
    }

    .trace-workspace {
      display: flex;
      overflow-y: auto;
      flex-direction: column;
    }

    .trace-list {
      max-height: 320px;
      border-right: 0;
      border-bottom: 1px solid var(--border-color-primary, #e5e7eb);
    }

    .trace-inspector {
      overflow: visible;
    }

    .inspector-header-inner,
    .timeline {
      padding-right: 20px;
      padding-left: 20px;
    }
  }

  @media (max-width: 700px) {
    .filter-wrap {
      flex: 1;
    }

    .count {
      width: 100%;
    }

    .inspector-title {
      flex-direction: column;
      gap: 12px;
    }

    .inspector-actions {
      order: 2;
    }

    .trace-metadata dl {
      grid-template-columns: 1fr;
    }

    .annotation-popover {
      right: 12px;
      left: 12px !important;
      width: auto !important;
    }
  }
</style>
