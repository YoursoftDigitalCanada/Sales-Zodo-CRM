// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { sanitizeEmailHtmlForDisplay } from "./email-html-sanitizer";

describe("sanitizeEmailHtmlForDisplay", () => {
  it("removes scripts, handlers, forms, and frames", () => {
    const result = sanitizeEmailHtmlForDisplay(`
      <p onclick="alert(1)">Hello <strong>team</strong></p>
      <script>alert(document.cookie)</script>
      <img src="x" onerror="alert(2)">
      <form action="https://attacker.example"><input autofocus></form>
      <iframe srcdoc="<script>alert(3)</script>"></iframe>
    `);

    expect(result).toContain("<p>Hello <strong>team</strong></p>");
    expect(result).not.toMatch(/<script|onclick|onerror|<form|<input|<iframe|srcdoc/i);
  });

  it("strips dangerous link schemes and forces safe external navigation", () => {
    const result = sanitizeEmailHtmlForDisplay(`
      <a href="javascript:alert(1)" target="_top">Bad</a>
      <a href="https://example.com/account">Safe</a>
    `);
    const container = document.createElement("div");
    container.innerHTML = result;
    const [badLink, safeLink] = Array.from(container.querySelectorAll("a"));

    expect(badLink.hasAttribute("href")).toBe(false);
    expect(safeLink.getAttribute("href")).toBe("https://example.com/account");
    expect(safeLink.getAttribute("target")).toBe("_blank");
    expect(safeLink.getAttribute("rel")).toBe("noopener noreferrer nofollow");
  });

  it("removes SVG payloads and preserves safe email formatting", () => {
    const result = sanitizeEmailHtmlForDisplay(`
      <svg><script>alert(1)</script><a href="javascript:alert(2)"><text>bad</text></a></svg>
      <h2>Quarterly update</h2>
      <table><tbody><tr><td colspan="2">Revenue</td></tr></tbody></table>
      <blockquote><em>Safe note</em></blockquote>
    `);

    expect(result).not.toMatch(/<svg|<script|javascript:|<text/i);
    expect(result).toContain("<h2>Quarterly update</h2>");
    expect(result).toContain('<td colspan="2">Revenue</td>');
    expect(result).toContain("<blockquote><em>Safe note</em></blockquote>");
  });

  it("blocks remote tracking images and permits embedded raster images", () => {
    const result = sanitizeEmailHtmlForDisplay(`
      <img src="https://tracker.example/open.gif" alt="Remote">
      <img src="data:image/png;base64,iVBORw0KGgo=" alt="Embedded">
      <img src="data:image/svg+xml;base64,PHN2Zy8+" alt="SVG">
    `);
    const container = document.createElement("div");
    container.innerHTML = result;
    const [remote, embedded, svg] = Array.from(container.querySelectorAll("img"));

    expect(remote.hasAttribute("src")).toBe(false);
    expect(remote.getAttribute("data-remote-image-blocked")).toBe("true");
    expect(embedded.getAttribute("src")).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(svg.hasAttribute("src")).toBe(false);
  });
});
