import {ArrowRight, Download, Edit3, Search, Trash2, Upload, X} from 'lucide-react';
import {useMemo, useRef, useState} from 'react';
import {
  AccessRoleConfig,
  BudgetTier,
  CAMPAIGN_PHASES,
  canAccessSection,
  formatWorkflowStatusLabel,
  isValidPosterRef,
  MemberRoleType,
  MovieProject,
  NavSection,
  ProjectStatus,
  ProjectTask,
} from '../../shared/types';
import {api} from '../lib/api';
import {PosterImage} from './PosterImage';
import {PriorityText, WorkflowStatusText} from './StatusText';

interface ReportingDashboardProps {
  projects: MovieProject[];
  tasks: ProjectTask[];
  productionHouses?: string[];
  userRole: MemberRoleType;
  accessRoles?: AccessRoleConfig[];
  onNavigate: (section: NavSection, projectId?: string) => void;
  onRefresh: () => Promise<void>;
}

const POSTER_PRESETS = [
  {
    label: 'Obsidian Horizon',
    url: '/src/assets/images/poster_obsidian_horizon_1796231133411.jpg',
  },
  {
    label: 'Monsoon Letters',
    url: '/src/assets/images/poster_monsoon_letters_1796231134840.jpg',
  },
  {
    label: 'Velocity 94',
    url: '/src/assets/images/poster_velocity_ninetyfour_1796231134786.jpg',
  },
];

interface MovieEditDraft {
  id: string;
  title: string;
  code: string;
  director: string;
  productionHouse: string;
  genre: string;
  releaseDate: string;
  territory: string;
  budgetTier: BudgetTier;
  status: ProjectStatus;
  posterUrl: string;
  posterS3Key: string;
  synopsis: string;
}

function isTaskFinished(task: ProjectTask): boolean {
  return task.status === 'Approved' || task.status === 'Completed';
}

export function ReportingDashboard({
  projects,
  tasks,
  productionHouses = [],
  userRole,
  accessRoles,
  onNavigate,
  onRefresh,
}: ReportingDashboardProps) {
  const [selectedFilmFilter, setSelectedFilmFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [editingMovie, setEditingMovie] = useState<MovieEditDraft | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [portfolioBusy, setPortfolioBusy] = useState(false);
  const [posterUploading, setPosterUploading] = useState(false);
  const [uploadedPosterName, setUploadedPosterName] = useState('');
  const [portfolioError, setPortfolioError] = useState('');
  const editPosterInputRef = useRef<HTMLInputElement | null>(null);

  const canManagePortfolio =
    canAccessSection(userRole, 'configuration', accessRoles) ||
    canAccessSection(userRole, 'onboarding', accessRoles);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (selectedFilmFilter !== 'all' && t.projectId !== selectedFilmFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          t.title.toLowerCase().includes(q) ||
          t.code.toLowerCase().includes(q) ||
          t.assigneeName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tasks, selectedFilmFilter, searchQuery]);

  const metrics = useMemo(() => {
    const total = filteredTasks.length;
    const approved = filteredTasks.filter(isTaskFinished).length;
    const pendingReview = filteredTasks.filter((t) =>
      t.status.startsWith('Pending'),
    ).length;
    const revisions = filteredTasks.filter(
      (t) => t.status === 'Revision Requested',
    ).length;
    const today = new Date().toISOString().slice(0, 10);
    const overdue = filteredTasks.filter(
      (t) => !isTaskFinished(t) && t.dueDate < today,
    ).length;

    const readinessPct = total > 0 ? Math.round((approved / total) * 100) : 0;
    return {
      total,
      approved,
      pendingReview,
      revisions,
      overdue,
      readinessPct,
    };
  }, [filteredTasks]);

  const phaseBreakdown = useMemo(() => {
    return CAMPAIGN_PHASES.map((phase) => {
      const items = filteredTasks.filter((t) => t.phase === phase);
      const done = items.filter(isTaskFinished).length;
      const inReview = items.filter((t) => t.status.startsWith('Pending')).length;
      const pct = items.length > 0 ? Math.round((done / items.length) * 100) : 0;
      return {phase, total: items.length, done, inReview, pct};
    });
  }, [filteredTasks]);

  const outstandingTasks = useMemo(() => {
    return filteredTasks
      .filter((t) => !isTaskFinished(t))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [filteredTasks]);

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  );

  function openEditMovie(proj: MovieProject) {
    setPortfolioError('');
    setConfirmDeleteId(null);
    setUploadedPosterName('');
    setEditingMovie({
      id: proj.id,
      title: proj.title,
      code: proj.code,
      director: proj.director,
      productionHouse: proj.productionHouse,
      genre: proj.genre,
      releaseDate: proj.releaseDate,
      territory: proj.territory,
      budgetTier: proj.budgetTier,
      status: proj.status,
      posterUrl: proj.posterUrl,
      posterS3Key: proj.posterS3Key || '',
      synopsis: proj.synopsis,
    });
  }

  async function handleEditPosterUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !editingMovie) return;
    setPortfolioError('');
    setPosterUploading(true);
    try {
      const uploaded = await api.uploadPoster(file, editingMovie.id);
      setEditingMovie((prev) =>
        prev
          ? {
              ...prev,
              posterUrl: uploaded.url,
              posterS3Key: uploaded.s3Key,
            }
          : null,
      );
      setUploadedPosterName(file.name);
    } catch (err) {
      setPortfolioError((err as Error).message);
    } finally {
      setPosterUploading(false);
      e.target.value = '';
    }
  }

  async function handleSaveMovieEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMovie) return;
    setPortfolioError('');
    const posterTrim = editingMovie.posterUrl.trim();
    if (!editingMovie.posterS3Key && !isValidPosterRef(posterTrim)) {
      setPortfolioError(
        'Poster must be a valid uploaded image, studio preset, or https:// URL.',
      );
      return;
    }

    setPortfolioBusy(true);
    try {
      await api.updateProject(editingMovie.id, {
        title: editingMovie.title.trim(),
        code: editingMovie.code.trim(),
        director: editingMovie.director.trim(),
        productionHouse: editingMovie.productionHouse.trim(),
        genre: editingMovie.genre.trim(),
        releaseDate: editingMovie.releaseDate,
        territory: editingMovie.territory.trim(),
        budgetTier: editingMovie.budgetTier,
        status: editingMovie.status,
        posterUrl: posterTrim,
        posterS3Key: editingMovie.posterS3Key,
        synopsis: editingMovie.synopsis.trim(),
      });
      setEditingMovie(null);
      await onRefresh();
    } catch (err) {
      setPortfolioError((err as Error).message);
    } finally {
      setPortfolioBusy(false);
    }
  }

  async function handleDeleteMovie(projectId: string) {
    setPortfolioError('');
    setPortfolioBusy(true);
    try {
      await api.deleteProject(projectId);
      setConfirmDeleteId(null);
      if (selectedFilmFilter === projectId) {
        setSelectedFilmFilter('all');
      }
      await onRefresh();
    } catch (err) {
      setPortfolioError((err as Error).message);
    } finally {
      setPortfolioBusy(false);
    }
  }

  function exportCsvReport() {
    const headers = [
      'Movie Code',
      'Movie Title',
      'Task Code',
      'Task Title',
      'Phase',
      'Team',
      'Assignee',
      'Due Date',
      'Priority',
      'Status',
      'Current Tier',
      'Max Tiers',
    ];
    const rows = filteredTasks.map((t) => {
      const proj = projectMap.get(t.projectId);
      return [
        proj?.code || '',
        proj?.title || '',
        t.code,
        t.title,
        t.phase,
        t.team,
        t.assigneeName,
        t.dueDate,
        t.priority,
        formatWorkflowStatusLabel(t),
        String(t.currentTier),
        String(t.maxTiers),
      ].map((cell) => `"${String(cell).replace(/"/g, '""')}"`);
    });
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ihorse-promotion-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-8">
      {/* Page Title & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Campaign Completion & Performance
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Real-time readiness, outstanding promotional deliverables, and approval throughput across iHorse Pictures releases.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            aria-label="Filter report by movie project"
            value={selectedFilmFilter}
            onChange={(e) => setSelectedFilmFilter(e.target.value)}
            className="h-9 px-3 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900"
          >
            <option value="all">All Movie Releases ({projects.length})</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={exportCsvReport}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">
            Active Movie Projects
          </p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {selectedFilmFilter === 'all' ? projects.length : 1}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.total} total promotional activities
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">
            Overall Readiness
          </p>
          <p className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {metrics.readinessPct}%
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.approved} of {metrics.total} tasks completed / approved
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">
            In Approval Hierarchy
          </p>
          <p className="mt-2 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
            {metrics.pendingReview}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Awaiting reviewer sign-off
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">
            Attention Required
          </p>
          <p className="mt-2 text-2xl font-semibold text-red-700 font-mono tabular-nums">
            {metrics.revisions + metrics.overdue}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.revisions} revisions · {metrics.overdue} past SLA date
          </p>
        </div>
      </div>

      {/* Movie Campaign Portfolio */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Movie Promotion Portfolio
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any film to customize its checklist, assign personnel, review approvals, or edit/delete the movie record.
            </p>
          </div>
          {canAccessSection(userRole, 'onboarding', accessRoles) && (
            <button
              type="button"
              onClick={() => onNavigate('onboarding')}
              className="text-xs font-medium text-slate-700 hover:text-slate-900 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>New Onboarding</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {portfolioError && !editingMovie && (
          <div className="mx-6 mt-4 p-3 rounded bg-red-50 border border-red-200 text-xs text-red-700">
            {portfolioError}
          </div>
        )}

        <div className="divide-y divide-slate-200">
          {projects.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No movie campaigns belong to your assigned Production Houses yet. Contact an Administrator for Production House access.
            </div>
          ) : (
            projects.map((proj) => {
              const pTasks = tasks.filter((t) => t.projectId === proj.id);
              const pApproved = pTasks.filter(isTaskFinished).length;
              const pPending = pTasks.filter((t) =>
                t.status.startsWith('Pending'),
              ).length;
              const pRevisions = pTasks.filter(
                (t) => t.status === 'Revision Requested',
              ).length;
              const pPct =
                pTasks.length > 0
                  ? Math.round((pApproved / pTasks.length) * 100)
                  : 0;
              const isConfirmingDelete = confirmDeleteId === proj.id;

              return (
                <div
                  key={proj.id}
                  className="p-5 hover:bg-slate-50/70 transition-colors space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                    <div className="flex items-start gap-4 min-w-0">
                      <PosterImage
                        src={proj.posterUrl}
                        alt={`${proj.title} promotional poster`}
                        title={proj.title}
                        className="w-14 h-20"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                          <span>{proj.code}</span>
                          <span aria-hidden="true">·</span>
                          <span>Release {proj.releaseDate}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans text-slate-700 font-medium">
                            {proj.status}
                          </span>
                        </div>
                        <h3 className="text-base font-semibold text-slate-900 mt-0.5 truncate">
                          {proj.title}
                        </h3>
                        <p className="text-xs text-slate-500 mt-1 truncate">
                          Dir. {proj.director} · {proj.productionHouse} ·{' '}
                          {proj.budgetTier} · {proj.territory}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-6 shrink-0">
                      <div className="w-48">
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="text-slate-600">Completion</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900">
                            {pPct}% ({pApproved}/{pTasks.length})
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-slate-900 rounded-full transition-all"
                            style={{width: `${pPct}%`}}
                          />
                        </div>
                        <div className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                          {pPending} in review · {pRevisions} revisions
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {canAccessSection(
                          userRole,
                          'configuration',
                          accessRoles,
                        ) && (
                          <button
                            type="button"
                            onClick={() => onNavigate('configuration', proj.id)}
                            className="h-8 px-3 rounded border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap"
                          >
                            Configure
                          </button>
                        )}
                        {canAccessSection(
                          userRole,
                          'execution',
                          accessRoles,
                        ) && (
                          <button
                            type="button"
                            onClick={() => onNavigate('execution', proj.id)}
                            className="h-8 px-3 rounded border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap"
                          >
                            Tasks
                          </button>
                        )}
                        {canAccessSection(
                          userRole,
                          'approvals',
                          accessRoles,
                        ) && (
                          <button
                            type="button"
                            onClick={() => onNavigate('approvals', proj.id)}
                            className="h-8 px-3 rounded bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors whitespace-nowrap"
                          >
                            Approvals
                          </button>
                        )}
                        {canManagePortfolio && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditMovie(proj)}
                              aria-label={`Edit ${proj.title}`}
                              title="Edit movie details"
                              className="h-8 px-2.5 rounded border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 inline-flex items-center gap-1"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPortfolioError('');
                                setConfirmDeleteId(
                                  isConfirmingDelete ? null : proj.id,
                                );
                              }}
                              aria-label={`Delete ${proj.title}`}
                              title="Delete movie project"
                              className="h-8 px-2.5 rounded border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {isConfirmingDelete && (
                    <div className="p-3 rounded-md bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <span className="text-red-800">
                        Delete <strong>{proj.title}</strong> ({pTasks.length}{' '}
                        associated tasks) permanently from DynamoDB?
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={portfolioBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-7 px-3 rounded border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={portfolioBusy}
                          onClick={() => handleDeleteMovie(proj.id)}
                          className="h-7 px-3 rounded bg-red-700 text-white font-medium hover:bg-red-800 disabled:opacity-50"
                        >
                          {portfolioBusy ? 'Deleting...' : 'Confirm Delete'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Edit Movie Modal */}
      {editingMovie && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Edit Movie Promotion Project
              </h2>
              <button
                type="button"
                onClick={() => setEditingMovie(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveMovieEdit}
              className="p-6 overflow-y-auto space-y-4 text-xs"
            >
              {portfolioError && (
                <div className="p-3 rounded bg-red-50 border border-red-200 text-red-700">
                  {portfolioError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">
                    Movie Title *
                  </label>
                  <input
                    required
                    value={editingMovie.title}
                    onChange={(e) =>
                      setEditingMovie({...editingMovie, title: e.target.value})
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Campaign Code
                  </label>
                  <input
                    required
                    value={editingMovie.code}
                    onChange={(e) =>
                      setEditingMovie({...editingMovie, code: e.target.value})
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Director *
                  </label>
                  <input
                    required
                    value={editingMovie.director}
                    onChange={(e) =>
                      setEditingMovie({
                        ...editingMovie,
                        director: e.target.value,
                      })
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Production House *
                  </label>
                  <input
                    required
                    list="edit-production-houses"
                    value={editingMovie.productionHouse}
                    onChange={(e) =>
                      setEditingMovie({
                        ...editingMovie,
                        productionHouse: e.target.value,
                      })
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200"
                  />
                  <datalist id="edit-production-houses">
                    {productionHouses.map((house) => (
                      <option key={house} value={house} />
                    ))}
                  </datalist>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Users assigned to this Production House automatically access this movie.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Target Release Date *
                  </label>
                  <input
                    required
                    type="date"
                    value={editingMovie.releaseDate}
                    onChange={(e) =>
                      setEditingMovie({
                        ...editingMovie,
                        releaseDate: e.target.value,
                      })
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Campaign Status
                  </label>
                  <select
                    value={editingMovie.status}
                    onChange={(e) =>
                      setEditingMovie({
                        ...editingMovie,
                        status: e.target.value as ProjectStatus,
                      })
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200 bg-white"
                  >
                    <option value="Onboarding">Onboarding</option>
                    <option value="Active Campaign">Active Campaign</option>
                    <option value="Release Week">Release Week</option>
                    <option value="Completed">Completed</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Budget Tier
                  </label>
                  <select
                    value={editingMovie.budgetTier}
                    onChange={(e) =>
                      setEditingMovie({
                        ...editingMovie,
                        budgetTier: e.target.value as BudgetTier,
                      })
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200 bg-white"
                  >
                    <option value="Tentpole">Tentpole</option>
                    <option value="Mid-Budget">Mid-Budget</option>
                    <option value="Prestige Indie">Prestige Indie</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Genre
                  </label>
                  <input
                    value={editingMovie.genre}
                    onChange={(e) =>
                      setEditingMovie({...editingMovie, genre: e.target.value})
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Distribution Territory
                  </label>
                  <input
                    value={editingMovie.territory}
                    onChange={(e) =>
                      setEditingMovie({
                        ...editingMovie,
                        territory: e.target.value,
                      })
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-2">
                  Key Art / Poster Image
                </label>
                <div className="flex flex-col sm:flex-row gap-4 items-start">
                  <PosterImage
                    src={editingMovie.posterUrl}
                    alt={`${editingMovie.title} poster preview`}
                    title={editingMovie.title || 'Poster'}
                    className="w-24 h-36"
                  />
                  <div className="flex-1 w-full space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={editPosterInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleEditPosterUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={posterUploading}
                        onClick={() => editPosterInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {posterUploading
                            ? 'Uploading to S3...'
                            : 'Upload Key Art to S3 (JPG / PNG / WebP)'}
                        </span>
                      </button>

                      {Boolean(editingMovie.posterS3Key) && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMovie({
                              ...editingMovie,
                              posterUrl: POSTER_PRESETS[0].url,
                              posterS3Key: '',
                            });
                            setUploadedPosterName('');
                          }}
                          className="h-8 px-2.5 rounded border border-red-200 text-red-700 hover:bg-red-50 text-[11px] font-medium"
                        >
                          Remove Upload
                        </button>
                      )}
                    </div>

                    {Boolean(editingMovie.posterS3Key) && (
                      <div className="px-2.5 py-1.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800">
                        Stored in S3 (movie-promotion)
                        {uploadedPosterName ? ` · ${uploadedPosterName}` : ''}.
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5">
                      {POSTER_PRESETS.map((preset) => (
                        <button
                          key={preset.url}
                          type="button"
                          onClick={() => {
                            setEditingMovie({
                              ...editingMovie,
                              posterUrl: preset.url,
                              posterS3Key: '',
                            });
                            setUploadedPosterName('');
                          }}
                          className={`px-2.5 py-1 rounded border text-[11px] ${
                            editingMovie.posterUrl === preset.url &&
                            !editingMovie.posterS3Key
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    {!editingMovie.posterS3Key && (
                      <input
                        value={editingMovie.posterUrl}
                        onChange={(e) =>
                          setEditingMovie({
                            ...editingMovie,
                            posterUrl: e.target.value,
                            posterS3Key: '',
                          })
                        }
                        placeholder="https://... or studio preset"
                        className="w-full h-9 px-3 rounded border border-slate-200 font-mono"
                      />
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Synopsis
                </label>
                <textarea
                  rows={2}
                  value={editingMovie.synopsis}
                  onChange={(e) =>
                    setEditingMovie({...editingMovie, synopsis: e.target.value})
                  }
                  className="w-full p-3 rounded border border-slate-200"
                />
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingMovie(null)}
                  className="h-9 px-4 rounded border border-slate-200 text-slate-700 font-medium hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={portfolioBusy}
                  className="h-9 px-5 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
                >
                  {portfolioBusy ? 'Saving...' : 'Save Movie Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Two-Column Analytics & Phase Readiness */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Phase Breakdown */}
        <section className="bg-white border border-slate-200 rounded-lg p-6">
          <h2 className="text-base font-semibold text-slate-900">
            Phase Completion Breakdown
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-5">
            Progress across standardized iHorse promotion stages.
          </p>
          <div className="space-y-4">
            {phaseBreakdown.map((row) => (
              <div key={row.phase}>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium text-slate-700 truncate pr-2">
                    {row.phase}
                  </span>
                  <span className="font-mono tabular-nums text-slate-600 shrink-0">
                    {row.done}/{row.total} ({row.pct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-full"
                    style={{width: `${row.pct}%`}}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Outstanding Activities Ledger */}
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Outstanding & Active Activities
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Sorted by nearest release SLA deadline.
              </p>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tasks or assignees..."
                className="h-8 pl-8 pr-3 w-56 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Task & Movie</th>
                  <th className="py-2.5 px-3">Owner</th>
                  <th className="py-2.5 px-3">Due Date</th>
                  <th className="py-2.5 px-3">Priority</th>
                  <th className="py-2.5 px-4">Workflow State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {outstandingTasks.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-10 text-center text-slate-500"
                    >
                      All filtered promotional activities are completed / approved.
                    </td>
                  </tr>
                ) : (
                  outstandingTasks.slice(0, 12).map((task) => {
                    const proj = projectMap.get(task.projectId);
                    const targetSection = task.status.startsWith('Pending')
                      ? 'approvals'
                      : 'execution';
                    const canNavigate = canAccessSection(
                      userRole,
                      targetSection,
                      accessRoles,
                    );
                    return (
                      <tr
                        key={task.id}
                        onClick={() => {
                          if (canNavigate) {
                            onNavigate(targetSection, task.projectId);
                          }
                        }}
                        className={
                          canNavigate
                            ? 'hover:bg-slate-50 cursor-pointer transition-colors'
                            : ''
                        }
                      >
                        <td className="py-2.5 px-4 max-w-[260px]">
                          <div className="font-medium text-slate-900 truncate">
                            {task.title}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {proj?.title} · {task.code}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="text-slate-800">{task.assigneeName}</div>
                          <div className="text-[11px] text-slate-500">
                            {task.team}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {task.dueDate}
                        </td>
                        <td className="py-2.5 px-3">
                          <PriorityText priority={task.priority} />
                        </td>
                        <td className="py-2.5 px-4">
                          <WorkflowStatusText status={task.status} task={task} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

