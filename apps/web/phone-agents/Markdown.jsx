import { createElement, memo } from "react";
import { parser, GFM } from "@lezer/markdown";

const markdown = parser.configure(GFM);
const tags = {
  Paragraph: "p",
  StrongEmphasis: "strong",
  Emphasis: "em",
  Strikethrough: "s",
  Blockquote: "blockquote",
  InlineCode: "code",
  ListItem: "li",
  BulletList: "ul",
  OrderedList: "ol",
  ATXHeading1: "h2",
  ATXHeading2: "h3",
  ATXHeading3: "h4",
  ATXHeading4: "h4",
  ATXHeading5: "h4",
  ATXHeading6: "h4",
  SetextHeading1: "h2",
  SetextHeading2: "h3",
  Table: "table",
  TableRow: "tr",
  TableCell: "td",
  TableHeader: "tr",
  Task: "span",
};
// Build text nodes from the Markdown syntax tree. No HTML execution, remote
// media, credential-bearing links, PC file access, or networking on render.
export const Markdown = memo(function Markdown({ text }) {
  if (text.length > 50_000) return <p>{text}</p>;
  const tree = markdown.parse(text);
  function render(node, depth = 0) {
    const { name, from, to } = node;
    const key = name + from;
    if (depth > 32) return text.slice(from, to);
    if (name === "HorizontalRule") return <hr key={key} />;
    if (name === "HardBreak") return <br key={key} />;
    if (name === "FencedCode" || name === "CodeBlock") {
      const code = node
        .getChildren("CodeText")
        .map((n) => text.slice(n.from, n.to))
        .join("\n");
      return (
        <pre key={key}>
          <code>{code}</code>
        </pre>
      );
    }
    if (name === "Link" || name === "Image") {
      const label = text.slice(from, to).match(/!?\[([^\]]+)\]/)?.[1];
      const target = node.getChild("URL");
      const url = target ? text.slice(target.from, target.to) : "";
      if (name === "Link" && /^https:\/\/[^\s]+$/i.test(url)) {
        return (
          <a key={key} href={url} rel="noreferrer">
            {label || url}
          </a>
        );
      }
      return label || "[Attachment on PC]";
    }
    if (name === "TaskMarker")
      return text.slice(from, to).includes(" ") ? "☐ " : "☑ ";
    if (/Mark$|TableDelimiter|CodeInfo|TableHeaderDelimiter/.test(name))
      return null;
    if (name !== "Document" && !tags[name]) return text.slice(from, to);
    const children = [];
    let pos = from;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (pos < child.from) children.push(text.slice(pos, child.from));
      children.push(render(child, depth + 1));
      pos = child.to;
    }
    if (pos < to) children.push(text.slice(pos, to));
    if (name === "Document") return children;
    if (name === "Table")
      return (
        <div className="table" key={key}>
          <table>
            <tbody>{children.filter((x) => typeof x !== "string")}</tbody>
          </table>
        </div>
      );
    return createElement(tags[name], { key }, ...children);
  }
  return render(tree.topNode);
});
