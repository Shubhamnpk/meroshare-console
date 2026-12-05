import { ChevronRight, FileText } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDate } from "@/lib/format";

export type PickerDocument = {
  url: string;
  name: string;
  submittedDate?: string | null;
};

type DocumentPickerModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  documents: PickerDocument[];
  onSelect: (document: PickerDocument) => void;
};

/** Shown only when a filing carries more than one PDF. Picks one to open. */
export function DocumentPickerModal({ open, onOpenChange, title, documents, onSelect }: DocumentPickerModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-full overflow-hidden border-primary/20 bg-card/95 p-0 shadow-2xl sm:w-[95vw] sm:max-w-lg">
        <DialogHeader className="border-b border-muted/20 px-5 pb-3 pt-5">
          <DialogTitle className="truncate pr-8 text-sm font-bold uppercase tracking-widest">{title}</DialogTitle>
          <p className="text-[0.7rem] text-muted-foreground">{documents.length} files attached · pick one to open</p>
        </DialogHeader>
        <ul className="max-h-[60vh] space-y-1 overflow-y-auto p-2">
          {documents.map((doc, index) => (
            <li key={`${doc.url}-${index}`}>
              <button
                type="button"
                onClick={() => onSelect(doc)}
                className="flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-primary">
                  <FileText className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold" title={doc.name}>
                    {doc.name || `Document ${index + 1}`}
                  </span>
                  {doc.submittedDate ? (
                    <span className="num block text-[0.65rem] text-muted-foreground">
                      Submitted {formatDate(doc.submittedDate)}
                    </span>
                  ) : null}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
