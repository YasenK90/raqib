import * as React from "react"
import { cn } from "@/lib/utils"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/ui/empty-state"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"

// DataTable — wrapper around dossier Table with built-in loading/empty/error states.
// Keeps pages consistent: every list page demonstrates Skeleton (loading),
// EmptyState (no rows), Alert (fetch error) per Phase 8 per-page-state checks.
//
// columns: [{ key, header, className, render(row) }]
// rows: array of data
// loading / error / emptyState props drive the three states.
const DataTable = ({
  columns,
  rows,
  loading = false,
  error = null,
  errorTitle = null,
  onRetry = null,
  onRetryLabel = null,
  emptyState,
  skeletonRows = 5,
  rowKey,
  className,
  ...props
}) => {
  if (error) {
    return (
      <Alert variant="destructive" className={className}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {errorTitle && <AlertTitle>{errorTitle}</AlertTitle>}
            <AlertDescription>{String(error)}</AlertDescription>
          </div>
          {onRetry && onRetryLabel && (
            <Button variant="secondary" size="sm" onClick={onRetry}>
              {onRetryLabel}
            </Button>
          )}
        </div>
      </Alert>
    )
  }

  if (loading) {
    return (
      <div className={cn("space-y-px border border-border bg-border", className)}>
        {Array.from({ length: skeletonRows }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full rounded-none bg-card" />
        ))}
      </div>
    )
  }

  if (!rows || rows.length === 0) {
    return (
      <EmptyState
        className={className}
        title={emptyState?.title || "No records"}
        message={emptyState?.message || "Nothing to report yet"}
        icon={emptyState?.icon}
        actionLabel={emptyState?.actionLabel}
        onAction={emptyState?.onAction}
      />
    )
  }

  return (
    <div className={cn("border border-border bg-card", className)} {...props}>
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((col) => (
              <TableHead key={col.key} className={col.className}>
                {col.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, i) => (
            <TableRow key={rowKey ? row[rowKey] : row.id || i}>
              {columns.map((col) => (
                <TableCell key={col.key} className={col.className}>
                  {col.render ? col.render(row) : row[col.key]}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export { DataTable }
