import {
  Check,
  ExternalLink,
  FileText,
  Mic,
  Paperclip,
  RotateCcw,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import {
  AccessRoleConfig,
  isValidHttpUrl,
  MovieProject,
  ProjectTask,
  TeamMember,
} from '../../shared/types';
import {api} from '../lib/api';
import {PriorityText, WorkflowStatusText} from './StatusText';

interface ApprovalQueueViewProps {
  projects: MovieProject[];
  tasks: ProjectTask[];
  accessRoles?: AccessRoleConfig[];
  selectedProjectId: string;
  activeActor: TeamMember;
  onRefresh: () => Promise<void>;
}

interface RecordedVoiceDraft {
  blob: Blob;
  mimeType: string;
  durationSec: number;
  previewUrl: string;
}

const EXT_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
};

function resolveMimeType(file: File): string {
  if (file.type && file.type.trim()) {
    return file.type.trim();
  }
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return EXT_TO_MIME[ext] || 'application/octet-stream';
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function actorCanReviewTask(
  actor: TeamMember,
  task: ProjectTask,
  accessRoles?: AccessRoleConfig[],
): boolean {
  if (!task.status.startsWith('Pending')) return false;
  if (actor.roleType === 'Admin' || actor.roleType === 'Executive Approver') {
    return true;
  }
  const step = task.approvalChain.find((s) => s.tier === task.currentTier);
  if (step && step.approverId && step.approverId === actor.id) return true;
  const roleCfg = accessRoles?.find((r) => r.name === actor.roleType);
  if (roleCfg) {
    return roleCfg.approvalTierLimit >= task.currentTier;
  }
  if (actor.roleType === 'Creative Director' && task.currentTier <= 2) {
    return true;
  }
  if (actor.roleType === 'Team Lead' && task.currentTier === 1) return true;
  return false;
}

export function ApprovalQueueView({
  projects,
  tasks,
  accessRoles,
  selectedProjectId,
  activeActor,
  onRefresh,
}: ApprovalQueueViewProps) {
  const [queueTab, setQueueTab] = useState<
    'my_queue' | 'all_pending' | 'revisions' | 'approved'
  >('all_pending');
  const [filmFilter, setFilmFilter] = useState<string>(selectedProjectId || 'all');
  const [selectedId, setSelectedId] = useState<string>('');
  const [reviewNote, setReviewNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  // File & Audio upload refs
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);

  // Voice Note MediaRecorder states
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [recordedVoice, setRecordedVoice] = useState<RecordedVoiceDraft | null>(
    null,
  );
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const recordingStartRef = useRef<number>(0);

  useEffect(() => {
    if (selectedProjectId) {
      setFilmFilter(selectedProjectId);
    }
  }, [selectedProjectId]);

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (filmFilter !== 'all' && t.projectId !== filmFilter) return false;
      if (queueTab === 'my_queue') {
        return actorCanReviewTask(activeActor, t, accessRoles);
      }
      if (queueTab === 'all_pending') {
        return t.status.startsWith('Pending');
      }
      if (queueTab === 'revisions') {
        return t.status === 'Revision Requested';
      }
      return t.status === 'Approved' || t.status === 'Completed';
    });
  }, [tasks, filmFilter, queueTab, activeActor, accessRoles]);

  const activeTask = useMemo(
    () => filteredTasks.find((t) => t.id === selectedId) || filteredTasks[0],
    [filteredTasks, selectedId],
  );

  function stopMediaResources() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {
        // ignore stop errors
      }
    }
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
      mediaStreamRef.current = null;
    }
    recordedChunksRef.current = [];
    setIsRecording(false);
    setRecordingSec(0);
  }

  useEffect(() => {
    setError('');
    setReviewNote('');
    stopMediaResources();
    setRecordedVoice((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, [activeTask?.id]);

  useEffect(() => {
    return () => {
      stopMediaResources();
    };
  }, []);

  async function handleReviewAction(action: 'approve' | 'request_revision') {
    if (!activeTask) return;
    setError('');
    if (action === 'request_revision' && !reviewNote.trim()) {
      setError('Please enter revision feedback before returning this task.');
      return;
    }

    setBusy(true);
    try {
      await api.transitionTask(
        activeTask.projectId,
        activeTask.id,
        action,
        reviewNote.trim(),
        activeActor.id,
      );
      await onRefresh();
      setReviewNote('');
      setFeedback(
        action === 'approve'
          ? 'Approval recorded in DynamoDB audit trail.'
          : 'Task returned to executor with revision notes.',
      );
      setTimeout(() => setFeedback(''), 3000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeTask) return;
    setError('');
    if (file.size > 15 * 1024 * 1024) {
      setError('Review file must be 15 MB or smaller.');
      return;
    }

    setAttachmentBusy(true);
    try {
      await api.uploadTaskAttachment(activeTask.projectId, activeTask.id, file, {
        kind: 'file',
        fileName: file.name,
        mimeType: resolveMimeType(file),
      });
      await onRefresh();
      setFeedback(`Uploaded "${file.name}" to S3 bucket (movie-promotion).`);
      setTimeout(() => setFeedback(''), 3000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAttachmentBusy(false);
    }
  }

  async function handleAudioFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeTask) return;
    setError('');
    if (file.size > 15 * 1024 * 1024) {
      setError('Voice note audio file must be 15 MB or smaller.');
      return;
    }

    setAttachmentBusy(true);
    try {
      await api.uploadTaskAttachment(activeTask.projectId, activeTask.id, file, {
        kind: 'voice_note',
        fileName: file.name,
        mimeType: resolveMimeType(file),
      });
      await onRefresh();
      setFeedback(`Uploaded voice note "${file.name}" to S3 (movie-promotion).`);
      setTimeout(() => setFeedback(''), 3000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAttachmentBusy(false);
    }
  }

  async function startVoiceRecording() {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError(
        'Microphone recording is not supported in this browser. Use "Upload Audio" instead.',
      );
      return;
    }

    if (recordedVoice?.previewUrl) {
      URL.revokeObjectURL(recordedVoice.previewUrl);
      setRecordedVoice(null);
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      mediaStreamRef.current = stream;

      const mimeCandidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg',
      ];
      const chosenMime =
        mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

      const recorder = chosenMime
        ? new MediaRecorder(stream, {mimeType: chosenMime})
        : new MediaRecorder(stream);

      recordedChunksRef.current = [];
      recordingStartRef.current = Date.now();
      setRecordingSec(0);
      setIsRecording(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        const elapsed = Math.max(
          1,
          Math.round((Date.now() - recordingStartRef.current) / 1000),
        );
        const finalMime =
          recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(recordedChunksRef.current, {type: finalMime});
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((tr) => tr.stop());
          mediaStreamRef.current = null;
        }
        setIsRecording(false);
        setRecordingSec(0);
        if (blob.size > 0) {
          setRecordedVoice({
            blob,
            mimeType: finalMime,
            durationSec: elapsed,
            previewUrl: URL.createObjectURL(blob),
          });
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      timerRef.current = window.setInterval(() => {
        setRecordingSec(
          Math.max(0, Math.floor((Date.now() - recordingStartRef.current) / 1000)),
        );
      }, 500);
    } catch (err) {
      stopMediaResources();
      setError(
        `Microphone access unavailable (${(err as Error).message}). You can use "Upload Audio" to attach a voice note.`,
      );
    }
  }

  function stopVoiceRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  }

  function discardVoiceDraft() {
    if (recordedVoice?.previewUrl) {
      URL.revokeObjectURL(recordedVoice.previewUrl);
    }
    setRecordedVoice(null);
  }

  async function uploadVoiceDraft() {
    if (!activeTask || !recordedVoice) return;
    setError('');
    setAttachmentBusy(true);
    try {
      const ext = recordedVoice.mimeType.includes('mp4')
        ? 'm4a'
        : recordedVoice.mimeType.includes('ogg')
          ? 'ogg'
          : 'webm';
      const fileName = `voice-note-${activeTask.code.toLowerCase()}-${Date.now()}.${ext}`;
      await api.uploadTaskAttachment(
        activeTask.projectId,
        activeTask.id,
        recordedVoice.blob,
        {
          kind: 'voice_note',
          fileName,
          mimeType: recordedVoice.mimeType,
          durationSec: recordedVoice.durationSec,
        },
      );
      discardVoiceDraft();
      await onRefresh();
      setFeedback('Voice note uploaded to S3 bucket (movie-promotion).');
      setTimeout(() => setFeedback(''), 3000);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAttachmentBusy(false);
    }
  }

  async function handleDeleteAttachment(attachmentId: string) {
    if (!activeTask) return;
    setError('');
    setAttachmentBusy(true);
    try {
      await api.deleteTaskAttachment(
        activeTask.projectId,
        activeTask.id,
        attachmentId,
      );
      await onRefresh();
      setFeedback('Attachment removed from S3.');
      setTimeout(() => setFeedback(''), 2500);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAttachmentBusy(false);
    }
  }

  const myQueueCount = useMemo(
    () => tasks.filter((t) => actorCanReviewTask(activeActor, t, accessRoles)).length,
    [tasks, activeActor, accessRoles],
  );
  const allPendingCount = useMemo(
    () => tasks.filter((t) => t.status.startsWith('Pending')).length,
    [tasks],
  );

  const canActOnSelected = activeTask
    ? actorCanReviewTask(activeActor, activeTask, accessRoles)
    : false;

  const taskAttachments = activeTask?.attachments || [];

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Hierarchical Review & Approval
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Multi-tier sign-off queue across Campaign Leads, iHorse Creative Directors, and Studio Executives.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-1 bg-slate-100 rounded-md">
            {[
              {id: 'my_queue' as const, label: `My Action (${myQueueCount})`},
              {
                id: 'all_pending' as const,
                label: `All Pending (${allPendingCount})`,
              },
              {id: 'revisions' as const, label: 'Revisions'},
              {id: 'approved' as const, label: 'Approved'},
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setQueueTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  queueTab === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter approvals by movie"
            value={filmFilter}
            onChange={(e) => setFilmFilter(e.target.value)}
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 max-h-[760px] overflow-y-auto">
          {filteredTasks.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No items in this review view.
            </div>
          ) : (
            filteredTasks.map((task) => {
              const selected = activeTask?.id === task.id;
              const proj = projectMap.get(task.projectId);
              const attCount = task.attachments?.length || 0;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => setSelectedId(task.id)}
                  className={`w-full text-left p-4 transition-colors block ${
                    selected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                    <span>
                      {task.code} · {proj?.title}
                    </span>
                    <span className="flex items-center gap-2">
                      {attCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-slate-600">
                          <Paperclip className="w-3 h-3" />
                          {attCount}
                        </span>
                      )}
                      <span>
                        Tier {task.currentTier}/{task.maxTiers}
                      </span>
                    </span>
                  </div>
                  <div className="mt-1 text-sm font-medium text-slate-900">
                    {task.title}
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 truncate">
                      Submitted by {task.assigneeName}
                    </span>
                    <WorkflowStatusText status={task.status} task={task} />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Review Inspector */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-5 text-xs">
          {!activeTask ? (
            <div className="py-16 text-center text-slate-500">
              Select a submission to inspect deliverables and approve or request revisions.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500">
                    {activeTask.code} · {projectMap.get(activeTask.projectId)?.title} · Due {activeTask.dueDate}
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900 mt-1">
                    {activeTask.title}
                  </h2>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <WorkflowStatusText
                    status={activeTask.status}
                    task={activeTask}
                  />
                  <PriorityText priority={activeTask.priority} />
                </div>
              </div>

              {/* Hierarchical Tier Stepper */}
              <div>
                <h3 className="font-semibold text-slate-900 mb-2.5">
                  Approval Hierarchy Progression
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {activeTask.approvalChain.map((step) => {
                    const isPassed =
                      activeTask.status === 'Approved' ||
                      activeTask.currentTier > step.tier;
                    const isCurrent =
                      activeTask.status.startsWith('Pending') &&
                      activeTask.currentTier === step.tier;
                    return (
                      <div
                        key={step.tier}
                        className={`p-3 rounded-md border ${
                          isPassed
                            ? 'border-emerald-200 bg-emerald-50/40'
                            : isCurrent
                              ? 'border-amber-300 bg-amber-50/50'
                              : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono">
                          <span className="font-semibold text-slate-700">
                            TIER {step.tier}
                          </span>
                          <span
                            className={
                              isPassed
                                ? 'text-emerald-700 font-medium'
                                : isCurrent
                                  ? 'text-amber-700 font-medium'
                                  : 'text-slate-400'
                            }
                          >
                            {isPassed
                              ? 'Approved'
                              : isCurrent
                                ? 'Awaiting'
                                : 'Queued'}
                          </span>
                        </div>
                        <div className="mt-1 font-medium text-slate-900">
                          {step.approverName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {step.roleLabel}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Deliverable & Checklist Verification */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">
                    Submitted Deliverables & Notes
                  </span>
                  {activeTask.deliverableUrl &&
                    isValidHttpUrl(activeTask.deliverableUrl) && (
                      <a
                        href={activeTask.deliverableUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-slate-900 underline"
                      >
                        <span>Inspect Deliverable Asset</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                </div>

                {activeTask.executionNotes && (
                  <p className="p-3 rounded bg-slate-50 border border-slate-200 text-slate-700">
                    {activeTask.executionNotes}
                  </p>
                )}

                <div className="border border-slate-200 rounded-md divide-y divide-slate-200">
                  {activeTask.checklist.map((item) => (
                    <div
                      key={item.id}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="text-slate-700">{item.label}</span>
                      <span
                        className={`font-mono text-[11px] ${
                          item.completed ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {item.completed ? 'Verified' : 'Incomplete'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Review Files & Voice Notes (AWS S3: movie-promotion) */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900">
                      Review Files & Voice Notes (S3)
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Upload reference documents or record voice notes directly to S3 bucket <span className="font-mono">movie-promotion</span>.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.jpg,.jpeg,.png,.webp,.mp4,.mov"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={attachmentBusy || isRecording}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-slate-300 bg-white text-slate-800 font-medium hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload File</span>
                    </button>

                    <input
                      ref={audioFileInputRef}
                      type="file"
                      accept="audio/*"
                      onChange={handleAudioFileUpload}
                      className="hidden"
                    />

                    {!isRecording ? (
                      <>
                        <button
                          type="button"
                          disabled={attachmentBusy}
                          onClick={startVoiceRecording}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-amber-300 bg-amber-50 text-amber-900 font-medium hover:bg-amber-100 disabled:opacity-50"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          <span>Record Voice Note</span>
                        </button>
                        <button
                          type="button"
                          disabled={attachmentBusy}
                          onClick={() => audioFileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Upload Audio</span>
                        </button>
                      </>
                    ) : (
                      <div className="inline-flex items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded bg-red-50 border border-red-200 text-red-700 font-mono tabular-nums font-medium">
                          <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                          <span>REC {formatDuration(recordingSec)}</span>
                        </span>
                        <button
                          type="button"
                          onClick={stopVoiceRecording}
                          className="inline-flex items-center gap-1 h-8 px-3 rounded bg-red-600 text-white font-medium hover:bg-red-700"
                        >
                          <Square className="w-3 h-3 fill-white" />
                          <span>Stop</span>
                        </button>
                        <button
                          type="button"
                          onClick={stopMediaResources}
                          className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Recorded Voice Note Preview Bar */}
                {recordedVoice && (
                  <div className="p-3 rounded-md border border-amber-300 bg-amber-50/70 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-amber-950">
                        Voice Note Preview ({formatDuration(recordedVoice.durationSec)} · {formatFileSize(recordedVoice.blob.size)})
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={attachmentBusy}
                          onClick={discardVoiceDraft}
                          className="h-7 px-2.5 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        >
                          Discard
                        </button>
                        <button
                          type="button"
                          disabled={attachmentBusy}
                          onClick={uploadVoiceDraft}
                          className="h-7 px-3 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
                        >
                          {attachmentBusy ? 'Uploading to S3...' : 'Attach Voice Note'}
                        </button>
                      </div>
                    </div>
                    <audio
                      controls
                      src={recordedVoice.previewUrl}
                      className="w-full h-8"
                    />
                  </div>
                )}

                {attachmentBusy && !recordedVoice && (
                  <div className="px-3 py-2 rounded bg-slate-50 border border-slate-200 text-slate-600">
                    Uploading media to S3 bucket <span className="font-mono">movie-promotion</span>...
                  </div>
                )}

                {/* Uploaded Attachments List */}
                {taskAttachments.length > 0 && (
                  <div className="space-y-2">
                    {taskAttachments.map((att) => (
                      <div
                        key={att.id}
                        className="p-3 rounded-md border border-slate-200 bg-slate-50/60 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 min-w-0">
                            {att.kind === 'voice_note' ? (
                              <Volume2 className="w-4 h-4 text-amber-700 shrink-0" />
                            ) : (
                              <FileText className="w-4 h-4 text-slate-700 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 truncate">
                                {att.fileName}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {att.kind === 'voice_note' ? 'Voice Note' : 'Review File'} ·{' '}
                                {formatFileSize(att.sizeBytes)}
                                {att.durationSec ? ` · ${formatDuration(att.durationSec)}` : ''} ·{' '}
                                {att.uploadedByName} · {att.uploadedAt.slice(0, 10)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {att.url && (
                              <a
                                href={att.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              >
                                <span>Open</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                            <button
                              type="button"
                              disabled={attachmentBusy}
                              onClick={() => handleDeleteAttachment(att.id)}
                              aria-label={`Delete ${att.fileName}`}
                              className="p-1.5 rounded text-slate-400 hover:text-red-700 disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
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
                )}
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

              {/* Decision Controls */}
              {activeTask.status.startsWith('Pending') && (
                <div className="pt-4 border-t border-slate-200 space-y-3">
                  {!canActOnSelected && (
                    <div className="p-3 rounded bg-amber-50 border border-amber-200 text-amber-800">
                      Current persona ({activeActor.name} · {activeActor.roleType}) does not hold Tier {activeTask.currentTier} authority. Sign in as the assigned reviewer or an Executive Approver / Admin to approve.
                    </div>
                  )}

                  <textarea
                    rows={2}
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    placeholder="Approval remarks or mandatory revision instructions..."
                    className="w-full p-3 rounded border border-slate-200"
                  />

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={busy || !canActOnSelected}
                      onClick={() => handleReviewAction('request_revision')}
                      className="inline-flex items-center gap-1.5 h-9 px-4 rounded border border-red-200 text-red-700 font-medium hover:bg-red-50 disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Request Revision</span>
                    </button>

                    <button
                      type="button"
                      disabled={busy || !canActOnSelected}
                      onClick={() => handleReviewAction('approve')}
                      className="inline-flex items-center gap-1.5 h-9 px-5 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>
                        {activeTask.currentTier >= activeTask.maxTiers
                          ? 'Grant Final Approval'
                          : `Approve Tier ${activeTask.currentTier} & Advance`}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Audit Trail */}
              <div className="pt-4 border-t border-slate-200">
                <h3 className="font-semibold text-slate-900 mb-2">
                  Audit Trail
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
