import { describe, expect, it } from "vitest";
import {
  highlightedCodeHtml,
  inferCodeLanguage,
  languageFromPath,
  markdownPlainText,
  normalizeLanguage,
  renderMarkdown,
  toolResultLanguage,
} from "./contentRendering.js";

describe("trace content rendering", () => {
  it("renders common Markdown without allowing raw HTML or unsafe links", () => {
    const html = renderMarkdown(
      '# Heading\n\n**strong** and [unsafe](javascript:alert(1))\n\n<script>alert("x")</script>',
    );

    expect(html).toContain(
      '<h3 class="markdown-heading markdown-heading-1">Heading</h3>',
    );
    expect(html).toContain("<strong>strong</strong>");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain("&lt;script&gt;");
    expect(renderMarkdown("![private](https://example.com/secret.png)"))
      .not.toContain("<img");
  });

  it("produces clean summaries without Markdown punctuation", () => {
    expect(markdownPlainText("## Result\n\nInspection **complete**.")).toBe(
      "Result Inspection complete.",
    );
  });

  it("highlights fenced code using normalized language aliases", () => {
    const html = renderMarkdown("```ts\nconst answer: number = 42;\n```");

    expect(normalizeLanguage("ts")).toBe("typescript");
    expect(html).toContain('data-language="TypeScript"');
    expect(html).toContain("hljs-keyword");
    expect(html).toContain("hljs-number");
  });

  it("escapes code before returning highlighted markup", () => {
    const html = highlightedCodeHtml('<script>alert("x")</script>', "xml");

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;");
  });

  it("infers languages from paths and structured content", () => {
    expect(languageFromPath("src/trace.ts")).toBe("typescript");
    expect(languageFromPath("Dockerfile")).toBe("dockerfile");
    expect(languageFromPath("TraceMessage.svelte")).toBe("svelte");
    expect(inferCodeLanguage('{"settled": true}')).toBe("json");
    expect(
      toolResultLanguage(
        { function: { name: "read", arguments: { path: "app.py" } } },
        "def main(): pass",
      ),
    ).toBe("python");
  });
});
