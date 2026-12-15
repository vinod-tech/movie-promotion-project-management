import {ExternalLink, FileText, Send, Volume2} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {
  DEFAULT_TEAMS,
  formatWorkflowStatusLabel,
  isValidHttpUrl,
  MovieProject,
  ProjectTask,
  TeamConfig,
  TeamMember,
} from '../../shared/types';
import {api} from '../lib/api';
import {PriorityText, WorkflowStatusText} from './StatusText';

interface TaskExecutionViewProps {
  projects: MovieProject[];
  tasks: ProjectTask[];
  teams?: TeamConfig[];
  selectedProjectId: string;
  onSelectProject: (id: string) => void;
  activeActor: TeamMember;
  onRefresh: () => Promise<void>;
}

export function TaskExecutionView({
  projects,
  tasks,
  teams,
  selectedProjectId,
  onSelectProject,
  activeActor,
  onRefresh,
}: TaskExecutionViewProps) {
  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const teamNames =
    teams && teams.length > 0 ? teams.map((t) => t.name) : DEFAULT_TEAMS;
  const [projectFilter, setProjectFilter] = useState<string>(selectedProjectId);
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [notesDraft, setNotesDraft] = useState('');
  const [urlDraft, setUrlDraft] = useState('');
  const [submissionNote, setSubmissionNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [togglingCheckId, setTogglingCheckId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (selectedProjectId) {
      setProjectFilter(selectedProjectId);
    }
  }, [selectedProjectId]);

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const visibleTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (projectFilter !== 'all' && t.projectId !== projectFilter) {
        return false;
      }
      if (scopeFilter === 'mine' && t.assigneeId !== activeActor.id) {
        return false;
      }
      if (
        scopeFilter !== 'all' &&
        scopeFilter !== 'mine' &&
        t.team !== scopeFilter
      ) {
        return false;
      }
      return true;
    });
  }, [tasks, projectFilter, scopeFilter, activeActor.id]);

  const activeTask = useMemo(() => {
    return (
      visibleTasks.find((t) => t.id === selectedTaskId) || visibleTasks[0]
    );
  }, [visibleTasks, selectedTaskId]);

  useEffect(() => {
    if (activeTask) {
      setNotesDraft(activeTask.executionNotes || '');
      setUrlDraft(activeTask.deliverableUrl || '');
      setSubmissionNote('');
      setError('');
    }
  }, [activeTask?.id]);

  async function toggleChecklistItem(itemId: string) {
    if (!activeTask || togglingCheckId) return;
    setError('');
    setTogglingCheckId(itemId);
    setSelectedTaskId(activeTask.id);
    const nextChecklist = activeTask.checklist.map((item) =>
      item.id === itemId
        ? {
            ...item,
            completed: !item.completed,
            completedBy: !item.completed ? activeActor.name : undefined,
            completedAt: !item.completed
              ? new Date().toISOString()
              : undefined,
          }
        : item,
    );
    try {
      await api.updateProjectTask(
        activeTask.projectId,
        activeTask.id,
        {checklist: nextChecklist},
        activeActor.id,
      );
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setTogglingCheckId(null);
    }
  }

  async function saveDeliverables() {
    if (!activeTask) return;
    setError('');
    if (!isValidHttpUrl(urlDraft)) {
      setError('Deliverable URL must begin with https:// or http://');
      return;
    }
    setBusy(true);
    try {
      await api.updateProjectTask(
        activeTask.projectId,
        activeTask.id,
        {
          executionNotes: notesDraft,
          deliverableUrl: urlDraft.trim(),
        },
        activeActor.id,
      );
      await onRefresh();
      setFeedback('Execution progress saved.');
      setTimeout(() => setFeedback(''), 2500);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTransition(action: 'start' | 'submit' | 'complete') {
    if (!activeTask) return;
    setError('');
    if (
      (action === 'submit' || action === 'complete') &&
      !isValidHttpUrl(urlDraft)
    ) {
      setError('Deliverable URL must begin with https:// or http://');
      return;
    }
    setBusy(true);
    try {
      // Persist latest notes & URL before transitioning
      await api.updateProjectTask(
        activeTask.projectId,
        activeTask.id,
        {
          executionNotes: notesDraft,
          deliverableUrl: urlDraft.trim(),
        },
        activeActor.id,
      );
      await api.transitionTask(
        activeTask.projectId,
        activeTask.id,
        action,
        submissionNote.trim(),
        activeActor.id,
      );
      await onRefresh();
      setSubmissionNote('');
      const tier1Approver =
        activeTask.approvalChain.find((s) => s.tier === 1)?.approverName || '';
      const tier1Label =
        tier1Approver && tier1Approver !== 'Unassigned'
          ? `${tier1Approver} Review`
          : 'Review';
      setFeedback(
        action === 'start'
          ? 'Task moved to In Execution.'
          : action === 'complete'
            ? 'Task marked as Completed (0-Tier).'
            : `Submitted for ${tier1Label}.`,
      );
      setTimeout(() => setFeedback(''), 3000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const isTaskExecutor = activeTask
    ? activeActor.roleType === 'Admin' ||
      (Boolean(activeTask.assigneeId) && activeTask.assigneeId === activeActor.id)
    : false;

  const isActionableStatus = activeTask
    ? activeTask.status === 'Not Started' ||
      activeTask.status === 'In Execution' ||
      activeTask.status === 'Revision Requested'
    : false;

  const canEditActive = Boolean(activeTask && isTaskExecutor && isActionableStatus);

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Task Assignment & Execution
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            iHorse and production team workspace to complete checklist deliverables and submit work into review.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-1 bg-slate-100 rounded-md">
            {[
              {id: 'all', label: 'All'},
              {id: 'mine', label: 'Assigned to Me'},
              ...teamNames.map((name) => ({id: name, label: name})),
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setScopeFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  scopeFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter tasks by movie"
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(e.target.value);
              if (e.target.value !== 'all') {
                onSelectProject(e.target.value);
              }
            }}
            className="h-9 px-3 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700"
          >
            <option value="all">All Movies</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Task Queue */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 max-h-[720px] overflow-y-auto">
          {visibleTasks.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No tasks match your current filter.
            </div>
          ) : (
            visibleTasks.map((task) => {
              const isSelected = activeTask?.id === task.id;
              const proj = projectMap.get(task.projectId);
              const doneCount = task.checklist.filter((c) => c.completed).length;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => setSelectedTaskId(task.id)}
                  className={`w-full text-left p-4 transition-colors block ${
                    isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-mono tabular-nums truncate">
                      {task.code} · {proj?.title}
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      Due {task.dueDate}
                    </span>
                  </div>
                  <div
                    className={`mt-1 text-sm font-medium ${
                      isSelected ? 'text-slate-900' : 'text-slate-800'
                    }`}
                  >
                    {task.title}
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 truncate">
                      {task.assigneeName} ({task.team}) · {doneCount}/
                      {task.checklist.length} items
                    </span>
                    <WorkflowStatusText status={task.status} task={task} />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Execution Workbench */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-5 text-xs">
          {!activeTask ? (
            <div className="py-16 text-center text-slate-500">
              Select a task from the queue to inspect and execute its deliverables.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
                    <span>{activeTask.code}</span>
                    <span aria-hidden="true">·</span>
                    <span>{projectMap.get(activeTask.projectId)?.title}</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeTask.phase}</span>
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900 mt-1">
                    {activeTask.title}
                  </h2>
                  <p className="text-slate-600 mt-1 leading-relaxed">
                    {activeTask.description}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-1 shrink-0">
                  <WorkflowStatusText
                    status={activeTask.status}
                    task={activeTask}
                  />
                  <PriorityText priority={activeTask.priority} />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-2 border-b border-slate-200">
                <div>
                  <span className="text-[11px] text-slate-400 block">
                    Assigned To
                  </span>
                  <span className="font-medium text-slate-900">
                    {activeTask.assigneeName}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block">Team</span>
                  <span className="font-medium text-slate-900">
                    {activeTask.team}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block">
                    Due Date
                  </span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {activeTask.dueDate}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-slate-400 block">
                    Approval Chain
                  </span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {activeTask.maxTiers === 0
                      ? '0-Tier (No Approval)'
                      : `${activeTask.maxTiers}-Tier Sign-Off`}
                  </span>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded bg-red-50 border border-red-200 text-red-700">
                  {error}
                </div>
              )}
              {feedback && (
                <div className="p-3 rounded bg-emerald-50 border border-emerald-200 text-emerald-700">
                  {feedback}
                </div>
              )}

              {/* Checklist Deliverables */}
              <div>
                <h3 className="font-semibold text-slate-900 mb-2.5">
                  Deliverable Checklist
                </h3>
                <div className="border border-slate-200 rounded-md divide-y divide-slate-200">
                  {activeTask.checklist.map((item) => (
                    <label
                      key={item.id}
                      className={`flex items-start justify-between gap-3 p-3 ${
                        canEditActive
                          ? 'cursor-pointer hover:bg-slate-50'
                          : 'opacity-80'
                      }`}
                    >
                      <span className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          disabled={!canEditActive || togglingCheckId === item.id}
                          checked={Boolean(item.completed)}
                          onChange={() => toggleChecklistItem(item.id)}
                          className="mt-0.5"
                        />
                        <span
                          className={
                            item.completed
                              ? 'line-through text-slate-400'
                              : 'text-slate-800'
                          }
                        >
                          {item.label}
                        </span>
                      </span>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {item.required ? 'Required' : 'Optional'}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Deliverable Asset Link & Execution Notes */}
              <div className="space-y-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Deliverable Asset / Vault Link
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      disabled={!canEditActive}
                      value={urlDraft}
                      onChange={(e) => setUrlDraft(e.target.value)}
                      placeholder="https://assets.ihorsepictures.com/..."
                      className="flex-1 h-9 px-3 rounded border border-slate-200 font-mono text-xs disabled:bg-slate-50"
                    />
                    {urlDraft && isValidHttpUrl(urlDraft) && (
                      <a
                        href={urlDraft}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 px-3 rounded border border-slate-200 inline-flex items-center gap-1 text-slate-700 hover:bg-slate-50"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Execution Notes
                  </label>
                  <textarea
                    rows={3}
                    disabled={!canEditActive}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Document cut versions, specs, or coordination notes..."
                    className="w-full p-3 rounded border border-slate-200 disabled:bg-slate-50"
                  />
                </div>
              </div>

              {/* Submission Controls */}
              {canEditActive ? (
                <div className="pt-4 border-t border-slate-200 space-y-3">
                  <input
                    type="text"
                    value={submissionNote}
                    onChange={(e) => setSubmissionNote(e.target.value)}
                    placeholder={
                      activeTask.maxTiers === 0
                        ? 'Optional completion note...'
                        : 'Optional handoff comment for reviewer...'
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={saveDeliverables}
                      className="h-9 px-4 rounded border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 disabled:opacity-50"
                    >
                      Save Progress
                    </button>

                    <div className="flex items-center gap-2">
                      {activeTask.status === 'Not Started' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleTransition('start')}
                          className="h-9 px-4 rounded border border-slate-900 text-slate-900 font-medium hover:bg-slate-50 disabled:opacity-50"
                        >
                          Start Execution
                        </button>
                      )}
                      {activeTask.maxTiers === 0 ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleTransition('complete')}
                          className="inline-flex items-center gap-1.5 h-9 px-5 rounded bg-emerald-700 text-white font-medium hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Complete Task</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleTransition('submit')}
                          className="inline-flex items-center gap-1.5 h-9 px-5 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {(() => {
                              const tier1Approver =
                                activeTask.approvalChain.find(
                                  (s) => s.tier === 1,
                                )?.approverName || '';
                              const targetLabel =
                                tier1Approver && tier1Approver !== 'Unassigned'
                                  ? `${tier1Approver} Review`
                                  : 'Review';
                              return activeTask.status === 'Revision Requested'
                                ? `Resubmit for ${targetLabel}`
                                : `Submit for ${targetLabel}`;
                            })()}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : isActionableStatus && !isTaskExecutor ? (
                <div className="p-3 rounded bg-amber-50 border border-amber-200 text-amber-800">
                  Only the assigned user (<strong>{activeTask.assigneeName || 'Unassigned'}</strong>) or an Admin can start, edit deliverables, and {activeTask.maxTiers === 0 ? 'complete' : 'submit'} this task.
                </div>
              ) : (
                <div className="p-3 rounded bg-slate-50 border border-slate-200 text-slate-600">
                  This task is currently{' '}
                  <strong>{formatWorkflowStatusLabel(activeTask)}</strong>.
                  {activeTask.status === 'Completed'
                    ? ' Completed directly via 0-Tier workflow.'
                    : activeTask.status === 'Approved'
                      ? ' Final approval completed.'
                      : ' Editing resumes only if a reviewer requests revisions.'}
                </div>
              )}

              {/* Reviewer S3 Files & Voice Notes (visible when present) */}
              {activeTask.attachments && activeTask.attachments.length > 0 && (
                <div className="pt-4 border-t border-slate-200 space-y-2.5">
                  <h3 className="font-semibold text-slate-900">
                    Review Files & Voice Notes
                  </h3>
                  <div className="space-y-2">
                    {activeTask.attachments.map((att) => (
                      <div
                        key={att.id}
                        className="p-3 rounded border border-slate-200 bg-slate-50/60 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {att.kind === 'voice_note' ? (
                              <Volume2 className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                            ) : (
                              <FileText className="w-3.5 h-3.5 text-slate-700 shrink-0" />
                            )}
                            <span className="font-medium text-slate-900 truncate">
                              {att.fileName}
                            </span>
                            <span className="text-[11px] text-slate-500 shrink-0">
                              by {att.uploadedByName}
                            </span>
                          </div>
                          {att.url && (
                            <a
                              href={att.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 underline shrink-0"
                            >
                              <span>Open</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        {att.kind === 'voice_note' && att.url && (
                          <audio
                            controls
                            preload="metadata"
                            src={att.url}
                            className="w-full h-8"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Activity & Audit History */}
              <div className="pt-4 border-t border-slate-200">
                <h3 className="font-semibold text-slate-900 mb-2.5">
                  Activity & Workflow Log
                </h3>
                <div className="space-y-2">
                  {[...activeTask.auditLog].reverse().map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-start justify-between gap-3 py-1.5 border-b border-slate-100 last:border-0"
                    >
                      <div>
                        <span className="font-medium text-slate-900">
                          {entry.actorName}
                        </span>{' '}
                        <span className="text-slate-500">
                          ({entry.actorRole}) · {entry.action}
                        </span>
                        {entry.note && (
                          <p className="text-slate-600 mt-0.5">{entry.note}</p>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                        {entry.timestamp.slice(0, 10)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
