import DOMPurify from "dompurify";

const ALLOWED_TAGS = [
  "a", "b", "blockquote", "br", "caption", "center", "code", "col", "colgroup",
  "dd", "del", "details", "div", "dl", "dt", "em", "figcaption", "figure", "h1",
  "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "ins", "kbd", "li", "ol",
  "p", "pre", "s", "small", "span", "strike", "strong", "sub", "summary", "sup",
  "table", "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul",
];

const ALLOWED_ATTRIBUTES = [
  "alt", "colspan", "data-remote-image-blocked", "dir", "height", "href", "lang",
  "rel", "rowspan", "scope", "src", "target", "title", "width",
];

const SAFE_LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);
const EMBEDDED_RASTER_IMAGE = /^data:image\/(?:png|gif|jpe?g|webp);base64,[a-z0-9+/=\s]+$/i;
const CID_IMAGE = /^cid:[^<>"'\s]+$/i;

function isSafeLink(value: string): boolean {
  if (value.startsWith("#")) return true;
  try {
    return SAFE_LINK_PROTOCOLS.has(new URL(value).protocol);
  } catch {
    return false;
  }
}

function isSafeEmbeddedImage(value: string): boolean {
  return CID_IMAGE.test(value) || EMBEDDED_RASTER_IMAGE.test(value);
}

/**
 * Defense-in-depth for historical messages and any API response that predates
 * server-side ingestion sanitization. External images are kept blocked.
 */
export function sanitizeEmailHtmlForDisplay(value?: string | null): string {
  if (!value) return "";

  const sanitized = DOMPurify.sanitize(value, {
    ALLOWED_TAGS: [...ALLOWED_TAGS],
    ALLOWED_ATTR: [...ALLOWED_ATTRIBUTES],
    ADD_ATTR: ["colspan", "rowspan", "scope"],
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ["base", "embed", "form", "iframe", "input", "link", "math", "meta", "object", "script", "style", "svg", "textarea"],
    FORBID_ATTR: ["action", "formaction", "ping", "poster", "srcdoc", "srcset", "style"],
  });

  const template = document.createElement("template");
  template.innerHTML = sanitized;

  template.content.querySelectorAll("a").forEach((anchor) => {
    const href = anchor.getAttribute("href")?.trim() || "";
    if (!href || !isSafeLink(href)) {
      anchor.removeAttribute("href");
    }
    anchor.setAttribute("target", "_blank");
    anchor.setAttribute("rel", "noopener noreferrer nofollow");
  });

  template.content.querySelectorAll("img").forEach((image) => {
    const src = image.getAttribute("src")?.trim() || "";
    image.removeAttribute("srcset");
    if (!src || !isSafeEmbeddedImage(src)) {
      image.removeAttribute("src");
      image.setAttribute("data-remote-image-blocked", "true");
      if (!image.getAttribute("alt")) image.setAttribute("alt", "Remote image blocked");
    }
  });

  return template.innerHTML;
}
