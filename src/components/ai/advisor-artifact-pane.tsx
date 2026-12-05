import { useMemo, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileDown,
  FileJson,
  FileSpreadsheet,
  FileText,
  Maximize2,
  Minimize2,
  X,
} from "lucide-react";
import { AdvisorMarkdown } from "@/components/ai/advisor-markdown";
import { Button } from "@/components/ui/button";
import type { AdvisorArtifact, ArtifactFormat } from "@/lib/ai/chat-store";
import {
  downloadArtifactNative,
  downloadArtifactPdf,
  parseCsvRows,
  sanitizeHtmlForPreview,
} from "@/lib/ai/artifact-export";
import { cn } from "@/lib/utils";

const FORMAT_LABELS: Record<ArtifactFormat, string> = {
  markdown: "Document",
  csv: "CSV Table",
  json: "JSON",
  html: "HTML",
  txt: "Text",
};

export function ArtifactFormatIcon({ format, className }: { format: ArtifactFormat; className?: string }) {
  const Icon = format === "csv" ? FileSpreadsheet : format === "json" ? FileJson : format === "html" ? Code2 : FileText;
  return <Icon className={className} aria-hidden />;
}

interface AdvisorArtifactPaneProps {
  artifact: AdvisorArtifact;
  allArtifacts?: AdvisorArtifact[];
  onSelectArtifact?: (artifact: AdvisorArtifact) => void;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onClose: () => void;
  hideClose?: boolean;
}

export function AdvisorArtifactPane({
  artifact,
  allArtifacts = [],
  onSelectArtifact,
  expanded = false,
  onToggleExpand,
  onClose,
  hideClose = false,
}: AdvisorArtifactPaneProps) {
  const [view, setView] = useState<"preview" | "source">("preview");
  const [copied, setCopied] = useState(false);

  const csvRows = useMemo(() => {
    if (artifact.format !== "csv") return [];
    return parseCsvRows(artifact.content);
  }, [artifact.content, artifact.format]);

  const safeHtml = useMemo(() => {
    if (artifact.format !== "html") return "";
    return sanitizeHtmlForPreview(artifact.content);
  }, [artifact.content, artifact.format]);

  const copyContent = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(artifact.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const canPdf = artifact.format === "markdown" || artifact.format === "csv" || artifact.format === "txt";

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-lg shadow-black/10">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-surface/70 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
            <ArtifactFormatIcon format={artifact.format} className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-display text-xs font-semibold text-foreground sm:text-sm">{artifact.title}</p>
            <div className="flex items-center gap-1.5 text-[0.65rem] text-muted-foreground">
              <span className="truncate font-mono">{artifact.filename}</span>
              <span>·</span>
              <span>{FORMAT_LABELS[artifact.format]}</span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onToggleExpand ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="hidden size-7 rounded-lg text-muted-foreground hover:text-foreground lg:inline-flex"
              onClick={onToggleExpand}
              title={expanded ? "Restore split view" : "Expand preview"}
              aria-label={expanded ? "Restore split view" : "Expand preview"}
            >
              {expanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
            </Button>
          ) : null}

          {!hideClose ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 rounded-lg text-muted-foreground hover:text-foreground"
              onClick={onClose}
              title="Close preview"
              aria-label="Close preview"
            >
              <X className="size-4" />
            </Button>
          ) : null}
        </div>
      </div>

      {/* Multi-artifact switcher when thread has >1 document */}
      {allArtifacts.length > 1 && onSelectArtifact ? (
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-border/50 bg-muted/20 px-3 py-1.5">
          {allArtifacts.map((item) => {
            const active = item.id === artifact.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectArtifact(item)}
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-0.5 text-[0.68rem] font-medium transition-colors",
                  active ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {item.title}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Toolbar: Preview/Source + Copy + Download */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 px-3.5 py-2 text-xs">
        <div className="inline-flex rounded-lg bg-muted/60 p-0.5">
          <button
            type="button"
            onClick={() => setView("preview")}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[0.7rem] font-medium transition-colors",
              view === "preview"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Eye className="size-3" aria-hidden />
            Preview
          </button>
          <button
            type="button"
            onClick={() => setView("source")}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[0.7rem] font-medium transition-colors",
              view === "source"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Code2 className="size-3" aria-hidden />
            Source
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 gap-1 rounded-lg px-2 text-[0.7rem]"
            onClick={copyContent}
          >
            {copied ? <Check className="size-3 text-gain" /> : <Copy className="size-3" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1 rounded-lg px-2.5 text-[0.7rem]"
            onClick={() => downloadArtifactNative(artifact)}
            title={`Download ${artifact.filename}`}
          >
            <Download className="size-3" />
            <span>.{artifact.filename.split(".").pop()}</span>
          </Button>

          {canPdf ? (
            <Button
              type="button"
              size="sm"
              className="h-7 gap-1 rounded-lg px-2.5 text-[0.7rem]"
              onClick={() => downloadArtifactPdf(artifact)}
              title="Download formatted PDF"
            >
              <FileDown className="size-3" />
              <span>PDF</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Preview / Source Body */}
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
        {view === "source" ? (
          <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-xl border border-border/60 bg-surface/60 p-3.5 font-mono text-xs leading-relaxed text-foreground/90">
            <code>{artifact.content}</code>
          </pre>
        ) : artifact.format === "markdown" ? (
          <div className="mx-auto max-w-2xl">
            <AdvisorMarkdown text={artifact.content} />
          </div>
        ) : artifact.format === "csv" ? (
          csvRows.length > 0 ? (
            <div className="space-y-2">
              <p className="num text-[0.68rem] text-muted-foreground">
                {Math.max(0, csvRows.length - 1)} data row{csvRows.length - 1 === 1 ? "" : "s"} · {csvRows[0]!.length}{" "}
                column{csvRows[0]!.length === 1 ? "" : "s"}
              </p>
              <div className="overflow-x-auto rounded-xl border border-border/60">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-muted/50">
                    <tr>
                      {csvRows[0]!.map((cell, idx) => (
                        <th key={idx} className="whitespace-nowrap px-3 py-2 font-semibold text-foreground">
                          {cell}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {csvRows.slice(1).map((row, rIdx) => (
                      <tr key={rIdx} className="border-t border-border/50 hover:bg-muted/20">
                        {csvRows[0]!.map((_, cIdx) => (
                          <td key={cIdx} className="num whitespace-nowrap px-3 py-1.5 text-foreground/90">
                            {row[cIdx] ?? ""}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Empty CSV file.</p>
          )
        ) : artifact.format === "html" ? (
          <iframe
            title={artifact.title}
            sandbox=""
            srcDoc={safeHtml}
            className="h-full min-h-[360px] w-full rounded-xl border border-border/60 bg-white"
          />
        ) : (
          <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-xl border border-border/60 bg-surface/60 p-3.5 font-mono text-xs leading-relaxed text-foreground/90">
            <code>{artifact.content}</code>
          </pre>
        )}
      </div>
    </div>
  );
}
