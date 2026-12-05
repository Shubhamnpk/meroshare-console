// A deliberately small Markdown renderer for advisor replies.
//
// Why not react-markdown: the advisor writes short answers with bold, lists,
// the odd table and inline code. That is ~80 lines of parsing, it produces
// React nodes (no dangerouslySetInnerHTML, so no injection surface), and it
// keeps the bundle honest. If replies ever grow to full documents, swap this
// for a real parser instead of extending it.

import type { ReactNode } from "react";

type Block =
  | { kind: "p"; lines: string[] }
  | { kind: "h"; level: number; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; start: number; items: string[] }
  | { kind: "quote"; lines: string[] }
  | { kind: "code"; text: string }
  | { kind: "hr" }
  | { kind: "table"; head: string[]; rows: string[][] };

const ORDERED = /^\s*(\d+)[.)]\s+/;
const BULLET = /^\s*[-*+]\s+/;
const HR = /^\s*([-*_])\1{2,}\s*$/;
const TABLE_DIVIDER = /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/;

function splitRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function parse(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? "";

    if (!line.trim()) {
      index += 1;
      continue;
    }

    if (line.trim().startsWith("```")) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? "").trim().startsWith("```")) {
        code.push(lines[index] ?? "");
        index += 1;
      }
      index += 1;
      blocks.push({ kind: "code", text: code.join("\n") });
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ kind: "h", level: heading[1]!.length, text: heading[2]!.trim() });
      index += 1;
      continue;
    }

    if (HR.test(line)) {
      blocks.push({ kind: "hr" });
      index += 1;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index] ?? "")) {
        quote.push((lines[index] ?? "").replace(/^\s*>\s?/, ""));
        index += 1;
      }
      blocks.push({ kind: "quote", lines: quote });
      continue;
    }

    // A table needs a header row followed by a divider row.
    if (line.includes("|") && TABLE_DIVIDER.test(lines[index + 1] ?? "") && (lines[index + 1] ?? "").includes("-")) {
      const head = splitRow(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && (lines[index] ?? "").includes("|") && (lines[index] ?? "").trim()) {
        rows.push(splitRow(lines[index] ?? ""));
        index += 1;
      }
      blocks.push({ kind: "table", head, rows });
      continue;
    }

    if (BULLET.test(line)) {
      const items: string[] = [];
      while (index < lines.length && BULLET.test(lines[index] ?? "")) {
        items.push((lines[index] ?? "").replace(BULLET, "").trim());
        index += 1;
      }
      blocks.push({ kind: "ul", items });
      continue;
    }

    const orderedMatch = ORDERED.exec(line);
    if (orderedMatch) {
      const start = Math.max(1, Number(orderedMatch[1]) || 1);
      const items: string[] = [];
      while (index < lines.length && ORDERED.test(lines[index] ?? "")) {
        items.push((lines[index] ?? "").replace(ORDERED, "").trim());
        index += 1;
      }
      blocks.push({ kind: "ol", start, items });
      continue;
    }

    const paragraph: string[] = [];
    while (
      index < lines.length &&
      (lines[index] ?? "").trim() &&
      !BULLET.test(lines[index] ?? "") &&
      !ORDERED.test(lines[index] ?? "") &&
      !HR.test(lines[index] ?? "") &&
      !/^#{1,4}\s/.test(lines[index] ?? "") &&
      !/^\s*>\s?/.test(lines[index] ?? "") &&
      !(lines[index] ?? "").trim().startsWith("```")
    ) {
      paragraph.push(lines[index] ?? "");
      index += 1;
    }
    blocks.push({ kind: "p", lines: paragraph });
  }

  return blocks;
}

const INLINE = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\n]+\*|_[^_\n]+_|\[[^\]]+\]\([^)\s]+\))/g;

function inline(text: string, keyBase: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  INLINE.lastIndex = 0;

  while ((match = INLINE.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyBase}-${match.index}`;

    if (token.startsWith("**") || token.startsWith("__")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`")) {
      nodes.push(
        <code key={key} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("[")) {
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      if (link && /^https?:\/\//i.test(link[2]!)) {
        nodes.push(
          <a
            key={key}
            href={link[2]}
            target="_blank"
            rel="noreferrer noopener"
            className="font-medium text-primary underline decoration-primary/40 underline-offset-2"
          >
            {link[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    last = match.index + token.length;
  }

  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function AdvisorMarkdown({ text }: { text: string }) {
  const blocks = parse(text);

  return (
    <div className="space-y-2.5 text-[0.925rem] leading-relaxed [&>*:first-child]:mt-0">
      {blocks.map((block, index) => {
        const key = `b${index}`;
        if (block.kind === "h") {
          const Tag = block.level <= 2 ? "h3" : "h4";
          return (
            <Tag key={key} className="pt-1 font-display text-sm font-semibold text-foreground">
              {inline(block.text, key)}
            </Tag>
          );
        }
        if (block.kind === "code") {
          return (
            <pre
              key={key}
              className="overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-3 font-mono text-xs leading-relaxed"
            >
              <code>{block.text}</code>
            </pre>
          );
        }
        if (block.kind === "quote") {
          return (
            <blockquote key={key} className="border-l-2 border-primary/40 pl-3 text-muted-foreground">
              {inline(block.lines.join(" "), key)}
            </blockquote>
          );
        }
        if (block.kind === "hr") {
          return <hr key={key} className="my-2 border-border/50" />;
        }
        if (block.kind === "ul" || block.kind === "ol") {
          if (block.kind === "ol") {
            return (
              <ol
                key={key}
                start={block.start}
                className="ml-5 list-decimal space-y-1 marker:font-medium marker:text-primary/70"
              >
                {block.items.map((item, itemIndex) => (
                  <li key={`${key}-${itemIndex}`}>{inline(item, `${key}-${itemIndex}`)}</li>
                ))}
              </ol>
            );
          }
          return (
            <ul key={key} className="ml-4 list-disc space-y-1 marker:text-primary/60">
              {block.items.map((item, itemIndex) => (
                <li key={`${key}-${itemIndex}`}>{inline(item, `${key}-${itemIndex}`)}</li>
              ))}
            </ul>
          );
        }
        if (block.kind === "table") {
          return (
            <div key={key} className="overflow-x-auto rounded-xl border border-border/60">
              <table className="w-full min-w-[18rem] border-collapse text-left text-[0.82rem]">
                <thead className="bg-muted/50">
                  <tr>
                    {block.head.map((cell, cellIndex) => (
                      <th
                        key={`${key}-h-${cellIndex}`}
                        className="whitespace-nowrap px-2.5 py-2 font-semibold text-foreground"
                      >
                        {inline(cell, `${key}-h-${cellIndex}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rowIndex) => (
                    <tr key={`${key}-r-${rowIndex}`} className="border-t border-border/50">
                      {row.map((cell, cellIndex) => (
                        <td
                          key={`${key}-r-${rowIndex}-${cellIndex}`}
                          className="px-2.5 py-1.5 align-top tabular-nums text-foreground/90"
                        >
                          {inline(cell, `${key}-r-${rowIndex}-${cellIndex}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={key} className="text-foreground/90">
            {inline(block.lines.join(" "), key)}
          </p>
        );
      })}
    </div>
  );
}
