import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock,
  ShieldAlert,
} from 'lucide-react';
import {
  formatWorkflowStatusLabel,
  ProjectTask,
  TaskPriority,
  WorkflowStatus,
} from '../../shared/types';

export function WorkflowStatusText({
  status,
  task,
  reviewerName,
}: {
  status: WorkflowStatus;
  task?: Pick<ProjectTask, 'status' | 'currentTier' | 'approvalChain'>;
  reviewerName?: string;
}) {
  const displayStatus = task
    ? formatWorkflowStatusLabel({...task, status})
    : status.startsWith('Pending')
      ? `Pending (${reviewerName?.trim() || 'Unassigned'}) Review`
      : status;

  switch (status) {
    case 'Approved':
    case 'Completed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{displayStatus}</span>
        </span>
      );
    case 'Pending L1 Review':
    case 'Pending L2 Review':
    case 'Pending L3 Sign-Off':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>{displayStatus}</span>
        </span>
      );
    case 'Revision Requested':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>Revision Requested</span>
        </span>
      );
    case 'In Execution':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-900 whitespace-nowrap">
          <Circle className="w-3.5 h-3.5 shrink-0 fill-slate-900 text-slate-900" />
          <span>In Execution</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
          <Circle className="w-3.5 h-3.5 shrink-0" />
          <span>Not Started</span>
        </span>
      );
  }
}

export function PriorityText({priority}: {priority: TaskPriority}) {
  if (priority === 'Critical') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 whitespace-nowrap">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
        <span>Critical</span>
      </span>
    );
  }
  if (priority === 'High') {
    return (
      <span className="text-xs font-medium text-amber-700 whitespace-nowrap">
        High
      </span>
    );
  }
  return (
    <span className="text-xs font-normal text-slate-500 whitespace-nowrap">
      Standard
    </span>
  );
}
