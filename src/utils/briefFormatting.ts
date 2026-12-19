export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Model output is untrusted. Escape text before inserting any of our own tags.
function formatInline(text: string): string {
  return escapeHtml(text).replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, stars, underscores) =>
    `<strong>${stars ?? underscores}</strong>`,
  );
}

export function formatBriefHtml(text: string): string {
  const blocks: string[] = [];
  let paragraph: string[] = [];
  let list: "ul" | "ol" | null = null;
  let nextNumber = 1;

  function flushParagraph() {
    if (paragraph.length) blocks.push(`<p>${paragraph.join("<br>")}</p>`);
    paragraph = [];
  }

  function closeList() {
    if (list) blocks.push(`</${list}>`);
    list = null;
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    const item = /^(?:[-*+•]|([0-9]{1,6})[.)])\s+(.+)$/.exec(line);
    if (item) {
      flushParagraph();
      const kind = item[1] ? "ol" : "ul";
      const number = Number(item[1]);
      if (list !== kind) {
        closeList();
        blocks.push(kind === "ol" ? `<ol start="${number}">` : "<ul>");
        list = kind;
        nextNumber = number;
      }
      const value = kind === "ol" && number !== nextNumber ? ` value="${number}"` : "";
      blocks.push(`<li${value}>${formatInline(item[2])}</li>`);
      nextNumber = number + 1;
    } else {
      closeList();
      if (!line || heading) {
        flushParagraph();
        if (heading) blocks.push(`<h3>${formatInline(heading[1])}</h3>`);
      } else {
        paragraph.push(formatInline(line));
      }
    }
  }
  closeList();
  flushParagraph();
  return blocks.join("");
}
