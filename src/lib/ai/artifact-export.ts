// Helpers for previewing, sanitizing, and downloading Sarathi document/file artifacts
// (native file download + branded MeroShare Console PDF export).

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { downloadText } from "@/components/export-dialog";
import type { AdvisorArtifact, ArtifactFormat } from "@/lib/ai/chat-store";

const MIME_BY_FORMAT: Record<ArtifactFormat, string> = {
  markdown: "text/markdown;charset=utf-8",
  csv: "text/csv;charset=utf-8",
  json: "application/json;charset=utf-8",
  html: "text/html;charset=utf-8",
  txt: "text/plain;charset=utf-8",
};

const EXT_BY_FORMAT: Record<ArtifactFormat, string> = {
  markdown: "md",
  csv: "csv",
  json: "json",
  html: "html",
  txt: "txt",
};

export function sanitizeArtifactFilename(raw: string | undefined, format: ArtifactFormat, title: string): string {
  const ext = EXT_BY_FORMAT[format];
  const base = (raw || title || "sarathi-document")
    .trim()
    .replace(/[/\\]+/g, "-")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/\.+$/, "");

  const safeBase = base || "sarathi-document";
  const lower = safeBase.toLowerCase();
  if (lower.endsWith(`.${ext}`)) return safeBase.slice(0, 80);
  const withoutOldExt = safeBase.replace(/\.[a-z0-9]{1,6}$/i, "");
  return `${(withoutOldExt || "sarathi-document").slice(0, 72)}.${ext}`;
}

/** Strip <script>, <iframe>, <object>, and inline event handlers for safe sandboxed HTML preview. */
export function sanitizeHtmlForPreview(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, "")
    .replace(/<embed\b[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

/** RFC-4180-friendly CSV parser for preview tables and PDF export. */
export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const text = csvText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

export function downloadArtifactNative(artifact: AdvisorArtifact): void {
  const mime = MIME_BY_FORMAT[artifact.format] ?? "text/plain;charset=utf-8";
  const payload = artifact.format === "csv" ? `\uFEFF${artifact.content}` : artifact.content;
  downloadText(artifact.filename, payload, mime);
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/[*_`~]{1,3}([^*_`~]+)[*_`~]{1,3}/g, "$1")
    .trim();
}

export function downloadArtifactPdf(artifact: AdvisorArtifact): void {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const margin = 42;
  const maxWidth = width - margin * 2;
  const generated = new Date().toLocaleString("en-GB", {
    timeZone: "Asia/Kathmandu",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const drawHeader = () => {
    doc.setFillColor(37, 99, 235);
    doc.rect(0, 0, width, 56, "F");
    doc.setFillColor(20, 184, 166);
    doc.rect(0, 0, 6, 56, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12.5);
    doc.text("MeroShare Investor Console · Sarathi", margin, 24);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(artifact.title.slice(0, 72), margin, 41);
    doc.text(`${generated} NPT`, width - margin, 41, { align: "right" });
  };

  drawHeader();
  let y = 78;

  const ensureSpace = (needed: number) => {
    if (y + needed > height - 48) {
      doc.addPage();
      drawHeader();
      y = 78;
    }
  };

  if (artifact.format === "csv") {
    const rows = parseCsvRows(artifact.content);
    if (rows.length > 0) {
      autoTable(doc, {
        head: [rows[0]!],
        body: rows.slice(1),
        startY: y,
        margin: { top: 72, bottom: 48, left: margin, right: margin },
        styles: { fontSize: 8, cellPadding: 4.5, textColor: [30, 41, 59], lineColor: [226, 232, 240], lineWidth: 0.5 },
        headStyles: { fillColor: [59, 130, 246], textColor: [255, 255, 255], fontStyle: "bold" },
        alternateRowStyles: { fillColor: [241, 245, 249] },
        didDrawPage: () => drawHeader(),
      });
    }
  } else {
    const lines = artifact.content.replace(/\r\n/g, "\n").split("\n");
    let i = 0;

    while (i < lines.length) {
      const line = lines[i] ?? "";
      const trimmed = line.trim();

      if (!trimmed) {
        y += 7;
        i += 1;
        continue;
      }

      // Markdown table block
      if (
        artifact.format === "markdown" &&
        line.includes("|") &&
        /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(lines[i + 1] ?? "")
      ) {
        const splitRow = (rawLine: string) =>
          rawLine
            .trim()
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((c) => stripInlineMarkdown(c));
        const head = splitRow(line);
        i += 2;
        const body: string[][] = [];
        while (i < lines.length && (lines[i] ?? "").includes("|") && (lines[i] ?? "").trim()) {
          body.push(splitRow(lines[i] ?? ""));
          i += 1;
        }
        autoTable(doc, {
          head: [head],
          body,
          startY: y,
          margin: { top: 72, bottom: 48, left: margin, right: margin },
          styles: {
            fontSize: 8.5,
            cellPadding: 4.5,
            textColor: [30, 41, 59],
            lineColor: [226, 232, 240],
            lineWidth: 0.5,
          },
          headStyles: { fillColor: [59, 130, 246], textColor: [255, 255, 255], fontStyle: "bold" },
          alternateRowStyles: { fillColor: [241, 245, 249] },
          didDrawPage: () => drawHeader(),
        });
        const lastAutoTable = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
        y = (lastAutoTable?.finalY ?? y + 40) + 12;
        continue;
      }

      const heading = artifact.format === "markdown" ? /^(#{1,4})\s+(.*)$/.exec(trimmed) : null;
      if (heading) {
        const level = heading[1]!.length;
        const size = level === 1 ? 14 : level === 2 ? 12 : 10.5;
        ensureSpace(size + 10);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(size);
        doc.setTextColor(15, 23, 42);
        const wrapped = doc.splitTextToSize(stripInlineMarkdown(heading[2]!), maxWidth) as string[];
        doc.text(wrapped, margin, y);
        y += wrapped.length * (size + 3) + 4;
        i += 1;
        continue;
      }

      if (artifact.format === "markdown" && /^([-*_])\1{2,}$/.test(trimmed)) {
        ensureSpace(12);
        doc.setDrawColor(203, 213, 225);
        doc.line(margin, y, width - margin, y);
        y += 10;
        i += 1;
        continue;
      }

      const textLine = artifact.format === "markdown" ? stripInlineMarkdown(trimmed.replace(/^[-*+]\s+/, "• ")) : line;
      const isMono = artifact.format === "json" || artifact.format === "html";
      doc.setFont(isMono ? "courier" : "helvetica", "normal");
      doc.setFontSize(isMono ? 8.5 : 9.5);
      doc.setTextColor(30, 41, 59);
      const wrapped = doc.splitTextToSize(textLine, maxWidth) as string[];
      for (const part of wrapped) {
        ensureSpace(14);
        doc.text(part, margin, y);
        y += 13;
      }
      i += 1;
    }
  }

  // Page numbers footer
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Generated by Sarathi · Page ${p} of ${pages}`, width - margin, height - 22, { align: "right" });
  }

  const pdfName = `${artifact.filename.replace(/\.[a-z0-9]{1,6}$/i, "")}.pdf`;
  doc.save(pdfName);
}
