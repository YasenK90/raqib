import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

// PAGINATION FOOTER — the ellipsis page strip from Invoices, shared so the
// admin lists paginate identically. Page labels and aria strings come from the
// caller (pages own i18n); the geometry lives here.
//
// props:
//   page, pages            — current page (1-based) and total page count
//   onPage(next)           — called with the target page; caller clamps
//   pageOf                 — translated "Page {page} of {pages}" string
//   ariaPageLabel(n)       — translated aria-label for a numbered page button
export function PaginationFooter({ page, pages, onPage, pageOf, ariaPageLabel, ariaPrevious, ariaNext }) {
  if (!pages || pages <= 1) return null;

  return (
    <div className="flex items-center justify-between border border-border bg-card px-5 py-3">
      <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
        {pageOf}
      </p>
      <div className="flex items-center gap-1.5">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          aria-label={ariaPrevious}
        >
          <ChevronLeft className="icon-directional h-4 w-4" aria-hidden="true" />
        </Button>
        {Array.from({ length: pages }, (_, i) => i + 1)
          .filter((p) => p === 1 || p === pages || Math.abs(p - page) <= 1)
          .reduce((acc, p, i, arr) => {
            if (i > 0 && p - arr[i - 1] > 1) acc.push('...');
            acc.push(p);
            return acc;
          }, [])
          .map((p, i) =>
            p === '...' ? (
              <span key={`ellipsis-${i}`} className="px-1 font-mono text-[0.6875rem] text-muted-foreground">
                …
              </span>
            ) : (
              <Button
                key={p}
                variant={p === page ? 'default' : 'ghost'}
                size="icon"
                onClick={() => onPage(p)}
                aria-label={ariaPageLabel(p)}
                aria-current={p === page ? 'page' : undefined}
              >
                {p}
              </Button>
            )
          )}
        <Button
          variant="ghost"
          size="icon"
          onClick={() => onPage(page + 1)}
          disabled={page >= pages}
          aria-label={ariaNext}
        >
          <ChevronRight className="icon-directional h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
