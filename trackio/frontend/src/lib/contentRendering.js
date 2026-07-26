import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdownLanguage from "highlight.js/lib/languages/markdown";
import php from "highlight.js/lib/languages/php";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import MarkdownIt from "markdown-it";
import { parseToolArguments, toolName } from "./traceUtils.js";

const MAX_HIGHLIGHT_LENGTH = 100_000;
const MAX_MARKDOWN_LENGTH = 250_000;

const languages = {
  bash,
  c,
  cpp,
  csharp,
  css,
  diff,
  dockerfile,
  go,
  ini,
  java,
  javascript,
  json,
  markdown: markdownLanguage,
  php,
  python,
  ruby,
  rust,
  sql,
  typescript,
  xml,
  yaml,
};

Object.entries(languages).forEach(([name, language]) => {
  hljs.registerLanguage(name, language);
});

const languageAliases = {
  cjs: "javascript",
  cs: "csharp",
  docker: "dockerfile",
  handlebars: "xml",
  html: "xml",
  js: "javascript",
  jsx: "javascript",
  md: "markdown",
  mjs: "javascript",
  py: "python",
  rb: "ruby",
  rs: "rust",
  sh: "bash",
  shell: "bash",
  svelte: "xml",
  ts: "typescript",
  tsx: "typescript",
  vue: "xml",
  yml: "yaml",
};

const extensionLanguages = {
  ".bash": "bash",
  ".c": "c",
  ".cc": "cpp",
  ".cjs": "javascript",
  ".cpp": "cpp",
  ".cs": "csharp",
  ".css": "css",
  ".diff": "diff",
  ".go": "go",
  ".h": "c",
  ".hpp": "cpp",
  ".htm": "xml",
  ".html": "xml",
  ".ini": "ini",
  ".java": "java",
  ".js": "javascript",
  ".json": "json",
  ".jsx": "jsx",
  ".md": "markdown",
  ".mjs": "javascript",
  ".patch": "diff",
  ".php": "php",
  ".py": "python",
  ".rb": "ruby",
  ".rs": "rust",
  ".scss": "css",
  ".sh": "bash",
  ".sql": "sql",
  ".svelte": "svelte",
  ".svg": "xml",
  ".toml": "ini",
  ".ts": "typescript",
  ".tsx": "tsx",
  ".vue": "vue",
  ".xml": "xml",
  ".yaml": "yaml",
  ".yml": "yaml",
};

export function normalizeLanguage(language) {
  const normalized = String(language || "")
    .trim()
    .toLocaleLowerCase()
    .replace(/^language-/, "");
  const resolved = languageAliases[normalized] || normalized;
  return hljs.getLanguage(resolved) ? resolved : "plaintext";
}

export function languageLabel(language) {
  const requested = String(language || "").trim().toLocaleLowerCase();
  const requestedLabels = {
    jsx: "JSX",
    svelte: "Svelte",
    tsx: "TSX",
    vue: "Vue",
  };
  if (requestedLabels[requested]) return requestedLabels[requested];
  const normalized = normalizeLanguage(language);
  const labels = {
    bash: "Shell",
    cpp: "C++",
    csharp: "C#",
    css: "CSS",
    diff: "Diff",
    dockerfile: "Dockerfile",
    go: "Go",
    ini: "Config",
    java: "Java",
    javascript: "JavaScript",
    json: "JSON",
    markdown: "Markdown",
    php: "PHP",
    plaintext: "Text",
    python: "Python",
    ruby: "Ruby",
    rust: "Rust",
    sql: "SQL",
    typescript: "TypeScript",
    xml: "HTML / XML",
    yaml: "YAML",
  };
  return labels[normalized] || normalized;
}

export function languageFromPath(path) {
  const value = String(path || "").trim();
  if (!value) return "plaintext";
  const fileName = value.split(/[\\/]/).pop()?.toLocaleLowerCase() || "";
  if (fileName === "dockerfile") return "dockerfile";
  const extensionIndex = fileName.lastIndexOf(".");
  if (extensionIndex < 0) return "plaintext";
  return extensionLanguages[fileName.slice(extensionIndex)] || "plaintext";
}

export function inferCodeLanguage(text, path = "") {
  const pathLanguage = languageFromPath(path);
  if (pathLanguage !== "plaintext") return pathLanguage;
  const value = String(text || "").trim();
  if (!value) return "plaintext";
  if (value.startsWith("diff --git ") || value.startsWith("@@ ")) return "diff";
  if (value.startsWith("#!/usr/bin/env python") || value.startsWith("#!/usr/bin/python")) {
    return "python";
  }
  if (value.startsWith("#!/usr/bin/env bash") || value.startsWith("#!/bin/bash")) {
    return "bash";
  }
  if (
    (value.startsWith("{") && value.endsWith("}")) ||
    (value.startsWith("[") && value.endsWith("]"))
  ) {
    try {
      JSON.parse(value);
      return "json";
    } catch {
      return "plaintext";
    }
  }
  return "plaintext";
}

export function toolResultLanguage(toolCall, text) {
  const name = toolName(toolCall);
  const args = parseToolArguments(toolCall);
  const path =
    args && typeof args === "object" && typeof args.path === "string"
      ? args.path
      : "";
  if (["read", "write", "edit"].includes(name)) {
    return inferCodeLanguage(text, path);
  }
  return inferCodeLanguage(text);
}

export function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function highlightedCodeHtml(code, language = "plaintext") {
  const value = String(code || "");
  const normalized = normalizeLanguage(language);
  if (normalized === "plaintext" || value.length > MAX_HIGHLIGHT_LENGTH) {
    return escapeHtml(value);
  }
  try {
    return hljs.highlight(value, {
      language: normalized,
      ignoreIllegals: true,
    }).value;
  } catch {
    return escapeHtml(value);
  }
}

export function renderCode(code, language = "plaintext") {
  const normalized = normalizeLanguage(language);
  const label = languageLabel(language);
  return `<pre class="code-block" data-language="${escapeHtml(label)}"><code class="hljs language-${escapeHtml(normalized)}">${highlightedCodeHtml(code, normalized)}</code></pre>`;
}

const markdown = new MarkdownIt({
  breaks: false,
  html: false,
  linkify: true,
  typographer: false,
});

markdown.renderer.rules.fence = (tokens, index) => {
  const token = tokens[index];
  const requestedLanguage = token.info.trim().split(/\s+/)[0];
  return renderCode(token.content, requestedLanguage);
};

markdown.renderer.rules.heading_open = (
  tokens,
  index,
  options,
  environment,
  renderer,
) => {
  const token = tokens[index];
  const sourceLevel = Number(token.tag.slice(1));
  token.tag = `h${Math.min(6, sourceLevel + 2)}`;
  token.attrJoin("class", `markdown-heading markdown-heading-${sourceLevel}`);
  return renderer.renderToken(tokens, index, options, environment);
};

markdown.renderer.rules.heading_close = (tokens, index, options, environment, renderer) => {
  const token = tokens[index];
  const sourceLevel = Number(token.tag.slice(1));
  token.tag = `h${Math.min(6, sourceLevel + 2)}`;
  return renderer.renderToken(tokens, index, options, environment);
};

markdown.renderer.rules.link_open = (tokens, index, options, environment, renderer) => {
  const token = tokens[index];
  token.attrSet("target", "_blank");
  token.attrSet("rel", "noopener noreferrer");
  return renderer.renderToken(tokens, index, options, environment);
};

markdown.renderer.rules.image = (tokens, index) => {
  const token = tokens[index];
  const alt = token.content || token.attrGet("alt") || "image";
  return `<span class="markdown-image-reference">[Image: ${escapeHtml(alt)}]</span>`;
};

export function renderMarkdown(source) {
  const value = String(source || "");
  if (value.length > MAX_MARKDOWN_LENGTH) {
    return `<pre class="oversized-content">${escapeHtml(value)}</pre>`;
  }
  return markdown.render(value);
}

export function markdownPlainText(source) {
  const extractInline = (tokens) =>
    tokens
      .map((token) => {
        if (token.children) return extractInline(token.children);
        if (["text", "code_inline"].includes(token.type)) return token.content;
        if (["softbreak", "hardbreak"].includes(token.type)) return " ";
        return "";
      })
      .join("");
  return markdown
    .parse(String(source || ""), {})
    .map((token) => {
      if (token.children) return extractInline(token.children);
      if (["fence", "code_block"].includes(token.type)) return token.content;
      return "";
    })
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
