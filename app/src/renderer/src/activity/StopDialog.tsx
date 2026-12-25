import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import type { SessionRow } from './activity-rows'

// Stop is the one action with no Undo, so it always asks and says which process ends.
export function StopDialog({ row, agent, busy, onClose, onStop }: { row: SessionRow; agent: string; busy: boolean; onClose: () => void; onStop: () => void }) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader className="min-w-0">
          <AlertDialogTitle className="max-w-full truncate" title={row.title}>Stop {row.title}?</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">
            This ends the {agent} process with pid {row.session.pid}. What it is doing now stops, and finished work stays. You cannot undo this.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel size="lg">Cancel</AlertDialogCancel>
          {/* The second click of a double click on the panel's Stop… can land here, before anyone has read the question. */}
          <AlertDialogAction size="lg" variant="destructive" className="text-destructive-text" disabled={busy} onClick={(e) => e.detail < 2 && onStop()}>
            Stop
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
