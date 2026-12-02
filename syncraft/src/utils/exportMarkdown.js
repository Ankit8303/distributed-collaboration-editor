/**
 * Converts HTML produced by TipTap into clean GitHub-Flavored Markdown.
 */
function nodeToMarkdown(node) {
  if (!node) return "";
  if (node.nodeType === 3) {
    return node.textContent || "";
  }
  if (node.nodeType !== 1) return "";

  const tag = node.tagName.toLowerCase();
  const childrenMd = Array.from(node.childNodes).map(nodeToMarkdown).join("");

  switch (tag) {
    case "h1":
      return `# ${childrenMd.trim()}\n\n`;
    case "h2":
      return `## ${childrenMd.trim()}\n\n`;
    case "h3":
      return `### ${childrenMd.trim()}\n\n`;
    case "h4":
      return `#### ${childrenMd.trim()}\n\n`;
    case "p": {
      const trimmed = childrenMd.trim();
      return trimmed ? `${trimmed}\n\n` : "\n";
    }
    case "br":
      return "  \n";
    case "strong":
    case "b":
      return `**${childrenMd}**`;
    case "em":
    case "i":
      return `*${childrenMd}*`;
    case "s":
    case "del":
    case "strike":
      return `~~${childrenMd}~~`;
    case "u":
      return `<u>${childrenMd}</u>`;
    case "code":
      if (node.parentElement && node.parentElement.tagName.toLowerCase() === "pre") {
        return childrenMd;
      }
      return `\`${childrenMd}\``;
    case "pre":
      return `\`\`\`\n${node.textContent || ""}\n\`\`\`\n\n`;
    case "blockquote":
      return (
        childrenMd
          .trim()
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n") + "\n\n"
      );
    case "a": {
      const href = node.getAttribute("href") || "";
      return href ? `[${childrenMd || href}](${href})` : childrenMd;
    }
    case "img": {
      const src = node.getAttribute("src") || "";
      const alt = node.getAttribute("alt") || "image";
      return src ? `![${alt}](${src})\n\n` : "";
    }
    case "ul": {
      const isTaskList = node.getAttribute("data-type") === "taskList";
      const items = Array.from(node.children)
        .filter((el) => el.tagName.toLowerCase() === "li")
        .map((li) => {
          const text = Array.from(li.childNodes)
            .map(nodeToMarkdown)
            .join("")
            .trim()
            .replace(/\n{2,}/g, "\n  ");
          if (isTaskList || li.getAttribute("data-type") === "taskItem") {
            const checked = li.getAttribute("data-checked") === "true";
            return `- [${checked ? "x" : " "}] ${text}`;
          }
          return `- ${text}`;
        })
        .join("\n");
      return items ? `${items}\n\n` : "";
    }
    case "ol": {
      const items = Array.from(node.children)
        .filter((el) => el.tagName.toLowerCase() === "li")
        .map((li, idx) => {
          const text = Array.from(li.childNodes)
            .map(nodeToMarkdown)
            .join("")
            .trim()
            .replace(/\n{2,}/g, "\n  ");
          return `${idx + 1}. ${text}`;
        })
        .join("\n");
      return items ? `${items}\n\n` : "";
    }
    case "table": {
      const rows = Array.from(node.querySelectorAll("tr"));
      if (rows.length === 0) return "";
      const lines = rows.map((tr) => {
        const cells = Array.from(tr.children).map((cell) =>
          (cell.textContent || "").trim().replace(/\|/g, "\\|")
        );
        return `| ${cells.join(" | ")} |`;
      });
      if (lines.length >= 1) {
        const colCount = rows[0].children.length || 1;
        const sep = `| ${Array(colCount).fill("---").join(" | ")} |`;
        lines.splice(1, 0, sep);
      }
      return `${lines.join("\n")}\n\n`;
    }
    default:
      return childrenMd;
  }
}

export function htmlToMarkdown(html) {
  if (!html) return "";
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  const raw = Array.from(doc.body.childNodes).map(nodeToMarkdown).join("");
  return raw.replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

const ALLOWED_IMAGE_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function validateEditorImageFile(file) {
  if (!file) return "Please select an image file.";
  if (!ALLOWED_IMAGE_MIME.has(file.type)) {
    return "Unsupported format. Use PNG, JPEG, WebP, or GIF.";
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return "Image exceeds the 5 MB limit.";
  }
  return null;
}
