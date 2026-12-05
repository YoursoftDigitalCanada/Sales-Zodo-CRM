/** Editor HTML as plain text with paragraphs and bullets kept, for the AI to refine. */
export function editorHtmlToText(html: string): string {
  const marked = html
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<\/(li)>/gi, "\n")
    .replace(/<\/(p|div|ul|ol|h[1-6]|blockquote|tr)>/gi, "\n\n")
    .replace(/<(strong|b)>/gi, "**")
    .replace(/<\/(strong|b)>/gi, "**")
    .replace(/<[^>]+>/g, "");
  const decoder = document.createElement("textarea");
  decoder.innerHTML = marked;
  return decoder.value.replace(/\u00A0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
