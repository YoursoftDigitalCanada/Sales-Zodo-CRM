const xmlEscape = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const plainText = (value) => value.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").trim();

// Build from the published release cards so RSS never invents a separate release history.
export function readUpdates(markup) {
  return [...markup.matchAll(/<h3 class="wn-card-title">([\s\S]*?)<\/h3>\s*<p class="wn-card-desc">([\s\S]*?)<\/p>[\s\S]*?<span class="wn-date">([^<]+)<\/span>/g)].map((match) => {
    const title = plainText(match[1]);
    const id = `update-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
    const date = new Date(`${match[3]} 00:00:00 GMT`);
    if (Number.isNaN(date.getTime())) throw new Error(`Invalid published release date: ${match[3]}`);
    return { title, description: plainText(match[2]), id, date };
  });
}

export function addUpdateAnchors(markup) {
  for (const update of readUpdates(markup)) {
    markup = markup.replace(`<h3 class="wn-card-title">${update.title}</h3>`, `<h3 class="wn-card-title" id="${update.id}">${update.title}</h3>`);
  }
  return markup;
}

export function createUpdatesFeed(markup) {
  const origin = "https://sales.zodo.ca";
  const updates = readUpdates(markup);
  if (!updates.length) throw new Error("Product updates feed must contain published releases");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>ZODO Sales product updates</title><link>${origin}/whats-new</link>
<description>Published ZODO product updates, improvements and fixes.</description><language>en-ca</language>
<atom:link href="${origin}/zodo-site/assets/updates.xml" rel="self" type="application/rss+xml"/>
${updates.map((update) => `<item><title>${xmlEscape(update.title)}</title><link>${origin}/whats-new#${update.id}</link><guid isPermaLink="true">${origin}/whats-new#${update.id}</guid><pubDate>${update.date.toUTCString()}</pubDate><description>${xmlEscape(update.description)}</description></item>`).join("\n")}
</channel></rss>\n`;
}
