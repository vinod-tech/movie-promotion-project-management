import {Plus, Trash2, UserPlus} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {
  AccessRoleConfig,
  ALL_MEMBER_ROLES,
  ApprovalStepConfig,
  ApprovalTierLevel,
  CAMPAIGN_PHASES,
  CampaignPhase,
  DEFAULT_TEAMS,
  MemberRoleType,
  MovieProject,
  OrganizationTeam,
  ProjectStatus,
  ProjectTask,
  TaskPriority,
  TeamConfig,
  TeamMember,
} from '../../shared/types';
import {api} from '../lib/api';
import {PosterImage} from './PosterImage';
import {WorkflowStatusText} from './StatusText';

interface ProjectConfigViewProps {
  projects: MovieProject[];
  selectedProjectId: string;
  onSelectProject: (id: string) => void;
  tasks: ProjectTask[];
  teamMembers: TeamMember[];
  teams?: TeamConfig[];
  accessRoles?: AccessRoleConfig[];
  currentUserRole?: MemberRoleType;
  activeActorId: string;
  onRefresh: () => Promise<void>;
}

export function ProjectConfigView({
  projects,
  selectedProjectId,
  onSelectProject,
  tasks,
  teamMembers,
  teams,
  accessRoles,
  currentUserRole,
  activeActorId,
  onRefresh,
}: ProjectConfigViewProps) {
  const project =
    projects.find((p) => p.id === selectedProjectId) || projects[0];
  const teamNames =
    teams && teams.length > 0 ? teams.map((t) => t.name) : DEFAULT_TEAMS;
  const availableRoles = useMemo(() => {
    const names =
      accessRoles && accessRoles.length > 0
        ? accessRoles.map((r) => r.name)
        : ALL_MEMBER_ROLES;
    return currentUserRole === 'Admin'
      ? names
      : names.filter((r) => r !== 'Admin');
  }, [accessRoles, currentUserRole]);

  const [activeTab, setActiveTab] = useState<'tasks' | 'teams' | 'hierarchy'>(
    'tasks',
  );
  const [savingMsg, setSavingMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [togglingMemberId, setTogglingMemberId] = useState<string | null>(null);

  // Custom task creation state
  const [showAddTask, setShowAddTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPhase, setNewTaskPhase] =
    useState<CampaignPhase>('Digital & Social');
  const [newTaskTeam, setNewTaskTeam] = useState<OrganizationTeam>(
    teamNames[0] || 'iHorse',
  );
  const [newTaskAssigneeId, setNewTaskAssigneeId] = useState('');
  const [newTaskDue, setNewTaskDue] = useState(
    project?.releaseDate || '2027-01-15',
  );
  const [newTaskPriority, setNewTaskPriority] =
    useState<TaskPriority>('High');
  const [newTaskTiers, setNewTaskTiers] = useState<ApprovalTierLevel>(2);
  const [newTaskCheckLabel, setNewTaskCheckLabel] = useState(
    'Deliverable verified and signed off',
  );

  // Add new team member state
  const [newMemName, setNewMemName] = useState('');
  const [newMemTitle, setNewMemTitle] = useState('');
  const [newMemEmail, setNewMemEmail] = useState('');
  const [newMemOrg, setNewMemOrg] = useState<OrganizationTeam>(
    teamNames[1] || teamNames[0] || 'Production',
  );
  const [newMemRole, setNewMemRole] = useState<MemberRoleType>('Executor');
  const [newMemPassword, setNewMemPassword] = useState('');
  const [newMemMovieIds, setNewMemMovieIds] = useState<string[]>(() =>
    project ? [project.id] : [],
  );

  // Hierarchy editing state
  const [hierarchyDraft, setHierarchyDraft] = useState<ApprovalStepConfig[]>(
    project?.approvalHierarchy || [],
  );

  useEffect(() => {
    if (project) {
      setHierarchyDraft(project.approvalHierarchy);
      setNewTaskDue(project.releaseDate);
      setNewMemMovieIds((prev) =>
        prev.includes(project.id) ? prev : [project.id],
      );
    }
  }, [project?.id]);

  const projectTasks = useMemo(
    () => tasks.filter((t) => t.projectId === project?.id),
    [tasks, project?.id],
  );

  const movieAssignedMembers = useMemo(() => {
    if (!project) return [];
    return teamMembers.filter((m) =>
      Array.isArray(m.assignedMovieIds)
        ? m.assignedMovieIds.includes(project.id)
        : project.teamMemberIds.includes(m.id),
    );
  }, [teamMembers, project?.id, project?.teamMemberIds]);

  const customTaskEligibleMembers = useMemo(
    () => movieAssignedMembers.filter((m) => m.org === newTaskTeam),
    [movieAssignedMembers, newTaskTeam],
  );

  useEffect(() => {
    if (
      newTaskAssigneeId &&
      !customTaskEligibleMembers.some((m) => m.id === newTaskAssigneeId)
    ) {
      setNewTaskAssigneeId('');
    }
  }, [customTaskEligibleMembers, newTaskAssigneeId]);

  if (!project) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
        No movie projects available. Start by onboarding a movie campaign.
      </div>
    );
  }

  async function updateTaskField(
    task: ProjectTask,
    updates: Partial<ProjectTask>,
  ) {
    setErrorMsg('');
    try {
      await api.updateProjectTask(
        project.id,
        task.id,
        updates,
        activeActorId,
      );
      await onRefresh();
      setSavingMsg(`Updated ${task.code}`);
      setTimeout(() => setSavingMsg(''), 2000);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  }

  async function handleCreateCustomTask(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    const assignee = customTaskEligibleMembers.find(
      (m) => m.id === newTaskAssigneeId,
    );
    try {
      await api.createProjectTask(
        project.id,
        {
          title: newTaskTitle,
          code: `CUS-${10 + projectTasks.length + 1}`,
          phase: newTaskPhase,
          description: 'Project-specific promotional deliverable.',
          team: newTaskTeam,
          assigneeId: assignee?.id || '',
          assigneeName: assignee?.name || 'Unassigned',
          dueDate: newTaskDue,
          priority: newTaskPriority,
          maxTiers: newTaskTiers,
          checklist: newTaskCheckLabel.trim()
            ? [
                {
                  id: `chk-${Date.now()}`,
                  label: newTaskCheckLabel.trim(),
                  required: true,
                },
              ]
            : [],
        },
        activeActorId,
      );
      setNewTaskTitle('');
      setNewTaskAssigneeId('');
      setShowAddTask(false);
      await onRefresh();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  }

  async function handleDeleteTask(taskId: string) {
    try {
      await api.deleteProjectTask(project.id, taskId, activeActorId);
      await onRefresh();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  }

  async function handleSaveHierarchy(propagate: boolean) {
    setErrorMsg('');
    try {
      await api.updateProject(
        project.id,
        {approvalHierarchy: hierarchyDraft},
        activeActorId,
      );
      if (propagate) {
        await api.applyProjectHierarchy(project.id, activeActorId);
      }
      await onRefresh();
      setSavingMsg(
        propagate
          ? 'Hierarchy saved & applied to all project tasks'
          : 'Project hierarchy saved',
      );
      setTimeout(() => setSavingMsg(''), 3000);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  }

  function toggleNewMemMovie(movieId: string) {
    setNewMemMovieIds((prev) =>
      prev.includes(movieId)
        ? prev.filter((id) => id !== movieId)
        : [...prev, movieId],
    );
  }

  async function toggleExistingMemberForProject(member: TeamMember) {
    if (togglingMemberId) return;
    setErrorMsg('');
    setTogglingMemberId(member.id);
    const currentAssigned = Array.isArray(member.assignedMovieIds)
      ? member.assignedMovieIds
      : project.teamMemberIds.includes(member.id)
        ? [project.id]
        : [];
    const isCurrentlyAssigned = currentAssigned.includes(project.id);
    const nextProjectMembers = isCurrentlyAssigned
      ? project.teamMemberIds.filter((id) => id !== member.id)
      : Array.from(new Set([...project.teamMemberIds, member.id]));

    try {
      await api.updateProject(
        project.id,
        {teamMemberIds: nextProjectMembers},
        activeActorId,
      );
      await onRefresh();
      setSavingMsg(
        isCurrentlyAssigned
          ? `Unassigned ${member.name} from ${project.title}`
          : `Assigned ${member.name} to ${project.title}`,
      );
      setTimeout(() => setSavingMsg(''), 2500);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setTogglingMemberId(null);
    }
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    if (newMemPassword && newMemPassword.length < 8) {
      setErrorMsg('Initial login password must be at least 8 characters.');
      return;
    }
    try {
      await api.createTeamMember(
        {
          name: newMemName.trim(),
          title: newMemTitle.trim(),
          email: newMemEmail.trim(),
          org: newMemOrg,
          roleType: newMemRole,
          assignedMovieIds: newMemMovieIds,
          ...(newMemPassword ? {password: newMemPassword} : {}),
        },
        activeActorId,
      );
      setNewMemName('');
      setNewMemTitle('');
      setNewMemEmail('');
      setNewMemPassword('');
      setNewMemMovieIds([project.id]);
      setSavingMsg('Personnel added and movie assignments synced.');
      setTimeout(() => setSavingMsg(''), 3000);
      await onRefresh();
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Project Selector */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <PosterImage
            src={project.posterUrl}
            alt={project.title}
            title={project.title}
            className="w-12 h-16"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
              <span>{project.code}</span>
              <span aria-hidden="true">·</span>
              <span>Release {project.releaseDate}</span>
            </div>
            <h1 className="text-xl font-bold text-slate-900 truncate">
              {project.title}
            </h1>
            <p className="text-xs text-slate-500 truncate">
              Dir. {project.director} · {project.productionHouse}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <select
            aria-label="Select movie project to configure"
            value={project.id}
            onChange={(e) => onSelectProject(e.target.value)}
            className="h-9 px-3 rounded border border-slate-200 bg-slate-50 text-xs font-medium text-slate-900"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} ({p.code})
              </option>
            ))}
          </select>

          <select
            aria-label="Project campaign status"
            value={project.status}
            onChange={async (e) => {
              await api.updateProject(
                project.id,
                {status: e.target.value as ProjectStatus},
                activeActorId,
              );
              await onRefresh();
            }}
            className="h-9 px-3 rounded border border-slate-200 bg-white text-xs font-medium text-slate-700"
          >
            <option value="Onboarding">Onboarding</option>
            <option value="Active Campaign">Active Campaign</option>
            <option value="Release Week">Release Week</option>
            <option value="Completed">Completed</option>
          </select>
        </div>
      </div>

      {/* Config Sub-Tabs */}
      <div className="flex items-center justify-between gap-4 border-b border-slate-200">
        <div className="flex items-center gap-1">
          {[
            {
              id: 'tasks' as const,
              label: `Customized Checklists & Tasks (${projectTasks.length})`,
            },
            {
              id: 'teams' as const,
              label: `Assigned Teams (${movieAssignedMembers.length})`,
            },
            {
              id: 'hierarchy' as const,
              label: 'Approval Hierarchy & Workflows',
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {savingMsg && (
          <span className="text-xs font-medium text-emerald-700">
            {savingMsg}
          </span>
        )}
      </div>

      {errorMsg && (
        <div className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {/* TAB 1: Customized Checklists & Tasks */}
      {activeTab === 'tasks' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500">
              Tailor task assignees, release SLA dates, and approval depth specifically for{' '}
              <span className="font-medium text-slate-900">{project.title}</span>.
            </p>
            <button
              type="button"
              onClick={() => setShowAddTask((v) => !v)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Custom Task</span>
            </button>
          </div>

          {showAddTask && (
            <form
              onSubmit={handleCreateCustomTask}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs"
            >
              <div className="font-semibold text-slate-900">
                Add Movie-Specific Promotional Activity
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-slate-600 mb-1">
                    Task Title *
                  </label>
                  <input
                    required
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="e.g. Regional IMAX Fan Screening Event"
                    className="w-full h-8 px-2.5 rounded border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Phase</label>
                  <select
                    value={newTaskPhase}
                    onChange={(e) =>
                      setNewTaskPhase(e.target.value as CampaignPhase)
                    }
                    className="w-full h-8 px-2 rounded border border-slate-200 bg-white"
                  >
                    {CAMPAIGN_PHASES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={newTaskDue}
                    onChange={(e) => setNewTaskDue(e.target.value)}
                    className="w-full h-8 px-2.5 rounded border border-slate-200 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">Team</label>
                  <select
                    value={newTaskTeam}
                    onChange={(e) =>
                      setNewTaskTeam(e.target.value as OrganizationTeam)
                    }
                    className="w-full h-8 px-2 rounded border border-slate-200 bg-white"
                  >
                    {teamNames.map((tName) => (
                      <option key={tName} value={tName}>
                        {tName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">
                    Assigned Employee ({newTaskTeam})
                  </label>
                  <select
                    value={newTaskAssigneeId}
                    onChange={(e) => setNewTaskAssigneeId(e.target.value)}
                    className="w-full h-8 px-2 rounded border border-slate-200 bg-white"
                  >
                    <option value="">
                      {customTaskEligibleMembers.length === 0
                        ? `Unassigned (no ${newTaskTeam} user assigned)`
                        : '-- Unassigned --'}
                    </option>
                    {customTaskEligibleMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.org})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Priority</label>
                  <select
                    value={newTaskPriority}
                    onChange={(e) =>
                      setNewTaskPriority(e.target.value as TaskPriority)
                    }
                    className="w-full h-8 px-2 rounded border border-slate-200 bg-white"
                  >
                    <option value="Critical">Critical</option>
                    <option value="High">High</option>
                    <option value="Standard">Standard</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">
                    Approval Tiers
                  </label>
                  <select
                    value={newTaskTiers}
                    onChange={(e) =>
                      setNewTaskTiers(
                        Number(e.target.value) as ApprovalTierLevel,
                      )
                    }
                    className="w-full h-8 px-2 rounded border border-slate-200 bg-white"
                  >
                    <option value={0}>0-Tier (No Approval)</option>
                    <option value={1}>1-Tier</option>
                    <option value={2}>2-Tier</option>
                    <option value={3}>3-Tier</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-600 mb-1">
                  Primary Checklist Deliverable
                </label>
                <input
                  value={newTaskCheckLabel}
                  onChange={(e) => setNewTaskCheckLabel(e.target.value)}
                  className="w-full h-8 px-2.5 rounded border border-slate-200"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddTask(false)}
                  className="h-8 px-3 rounded border border-slate-200 text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-8 px-4 rounded bg-slate-900 text-white font-medium"
                >
                  Create Task
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">Code & Task</th>
                    <th className="py-2.5 px-3">Team</th>
                    <th className="py-2.5 px-3">Assigned Employee</th>
                    <th className="py-2.5 px-3">Due Date</th>
                    <th className="py-2.5 px-3">Tiers</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-4 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {projectTasks.map((task) => {
                    const eligibleEmployees = movieAssignedMembers.filter(
                      (m) => m.org === task.team,
                    );
                    const assigneeValid = eligibleEmployees.some(
                      (m) => m.id === task.assigneeId,
                    );
                    return (
                      <tr key={task.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 max-w-sm">
                          <div className="font-medium text-slate-900">
                            {task.title}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {task.code} · {task.phase} · {task.checklist.length}{' '}
                            checklist items
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Team for ${task.title}`}
                            value={task.team}
                            onChange={(e) => {
                              const nextTeam = e.target.value as OrganizationTeam;
                              const stillEligible = movieAssignedMembers.some(
                                (m) =>
                                  m.id === task.assigneeId &&
                                  m.org === nextTeam,
                              );
                              updateTaskField(task, {
                                team: nextTeam,
                                ...(stillEligible
                                  ? {}
                                  : {assigneeId: '', assigneeName: 'Unassigned'}),
                              });
                            }}
                            className="h-7 px-2 rounded border border-slate-200 bg-white text-xs"
                          >
                            {teamNames.map((tName) => (
                              <option key={tName} value={tName}>
                                {tName}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Assignee for ${task.title}`}
                            value={assigneeValid ? task.assigneeId : ''}
                            onChange={(e) => {
                              if (!e.target.value) {
                                updateTaskField(task, {
                                  assigneeId: '',
                                  assigneeName: 'Unassigned',
                                });
                                return;
                              }
                              const mem = eligibleEmployees.find(
                                (m) => m.id === e.target.value,
                              );
                              if (mem) {
                                updateTaskField(task, {
                                  assigneeId: mem.id,
                                  assigneeName: mem.name,
                                });
                              }
                            }}
                            className="h-7 px-2 rounded border border-slate-200 bg-white text-xs max-w-[210px]"
                          >
                            <option value="">
                              {eligibleEmployees.length === 0
                                ? `Unassigned (no ${task.team} user)`
                                : '-- Unassigned --'}
                            </option>
                            {eligibleEmployees.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name} ({m.org})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <input
                            type="date"
                            value={task.dueDate}
                            onChange={(e) =>
                              updateTaskField(task, {dueDate: e.target.value})
                            }
                            className="h-7 px-2 rounded border border-slate-200 font-mono text-xs tabular-nums"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Approval tiers for ${task.title}`}
                            value={task.maxTiers}
                            onChange={(e) => {
                              const tiers = Number(
                                e.target.value,
                              ) as ApprovalTierLevel;
                              updateTaskField(task, {
                                maxTiers: tiers,
                                approvalChain: project.approvalHierarchy.slice(
                                  0,
                                  tiers,
                                ),
                              });
                            }}
                            className="h-7 px-2 rounded border border-slate-200 bg-white font-mono text-xs"
                          >
                            <option value={0}>0-Tier</option>
                            <option value={1}>1-Tier</option>
                            <option value={2}>2-Tier</option>
                            <option value={3}>3-Tier</option>
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <WorkflowStatusText status={task.status} task={task} />
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteTask(task.id)}
                            aria-label={`Remove ${task.title}`}
                            className="p-1 text-slate-400 hover:text-red-700"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Team Roster */}
      {activeTab === 'teams' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Team Assignment Directory · {project.title}
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Toggle assignment to control movie access and eligible hierarchy reviewers.
                </p>
              </div>
              <span className="font-mono text-[11px] text-slate-500 shrink-0">
                {movieAssignedMembers.length} assigned
              </span>
            </div>
            <div className="divide-y divide-slate-200">
              {teamMembers.map((mem) => {
                const isAssigned = movieAssignedMembers.some(
                  (m) => m.id === mem.id,
                );
                return (
                  <div
                    key={mem.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900">
                        {mem.name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {mem.title} · {mem.email}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right">
                        <div className="font-medium text-slate-800">
                          {mem.org}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {mem.roleType}
                        </div>
                      </div>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1.5 rounded border border-slate-200 hover:bg-slate-50">
                        <input
                          type="checkbox"
                          disabled={togglingMemberId === mem.id}
                          checked={isAssigned}
                          onChange={() => toggleExistingMemberForProject(mem)}
                        />
                        <span
                          className={
                            isAssigned
                              ? 'text-emerald-700 font-medium'
                              : 'text-slate-500'
                          }
                        >
                          {togglingMemberId === mem.id
                            ? 'Saving...'
                            : isAssigned
                              ? 'Assigned'
                              : 'Assign'}
                        </span>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <form
            onSubmit={handleAddMember}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 h-fit"
          >
            <div className="flex items-center gap-2 font-semibold text-slate-900 text-sm">
              <UserPlus className="w-4 h-4" />
              <span>Add Team Personnel</span>
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Full Name *</label>
              <input
                required
                value={newMemName}
                onChange={(e) => setNewMemName(e.target.value)}
                placeholder="e.g. Kabir Sharma"
                className="w-full h-8 px-2.5 rounded border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Job Title *</label>
              <input
                required
                value={newMemTitle}
                onChange={(e) => setNewMemTitle(e.target.value)}
                placeholder="e.g. Trailer Producer"
                className="w-full h-8 px-2.5 rounded border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Email *</label>
              <input
                required
                type="email"
                value={newMemEmail}
                onChange={(e) => setNewMemEmail(e.target.value)}
                placeholder="name@studio.com"
                className="w-full h-8 px-2.5 rounded border border-slate-200"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-600 mb-1">Team</label>
                <select
                  value={newMemOrg}
                  onChange={(e) =>
                    setNewMemOrg(e.target.value as OrganizationTeam)
                  }
                  className="w-full h-8 px-2 rounded border border-slate-200 bg-white"
                >
                  {teamNames.map((tName) => (
                    <option key={tName} value={tName}>
                      {tName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">
                  Access Role
                </label>
                <select
                  value={newMemRole}
                  onChange={(e) =>
                    setNewMemRole(e.target.value as MemberRoleType)
                  }
                  className="w-full h-8 px-2 rounded border border-slate-200 bg-white"
                >
                  {availableRoles.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-slate-600 mb-1">
                Initial Login Password
              </label>
              <input
                type="password"
                value={newMemPassword}
                onChange={(e) => setNewMemPassword(e.target.value)}
                placeholder="Min 8 chars (optional)"
                className="w-full h-8 px-2.5 rounded border border-slate-200"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-slate-600">
                  Assigned Movies ({newMemMovieIds.length})
                </label>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setNewMemMovieIds(projects.map((p) => p.id))}
                    className="text-slate-600 hover:text-slate-900 underline"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewMemMovieIds([])}
                    className="text-slate-500 hover:text-slate-900 underline"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="max-h-32 overflow-y-auto border border-slate-200 rounded divide-y divide-slate-100 bg-slate-50/40">
                {projects.map((proj) => (
                  <label
                    key={proj.id}
                    className="flex items-center gap-2 px-2.5 py-1.5 cursor-pointer hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={newMemMovieIds.includes(proj.id)}
                      onChange={() => toggleNewMemMovie(proj.id)}
                    />
                    <span className="truncate text-slate-800">
                      {proj.title}{' '}
                      <span className="text-slate-400 font-mono">
                        ({proj.code})
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="w-full h-9 rounded bg-slate-900 text-white font-medium hover:bg-slate-800"
            >
              Add to Roster
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: Approval Hierarchy */}
      {activeTab === 'hierarchy' && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6 text-xs">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Project Hierarchical Approval Chain
            </h2>
            <p className="text-slate-500 mt-0.5">
              Define who reviews and signs off promotional deliverables at each escalation tier (limited to users assigned to {project.title}).
            </p>
          </div>

          {movieAssignedMembers.length === 0 && (
            <div className="p-3 rounded bg-amber-50 border border-amber-200 text-amber-800">
              No users are assigned to {project.title}. Assign users in the Assigned Teams tab or Admin Console to populate Assigned Reviewers.
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {hierarchyDraft.map((step, idx) => {
              const approverInMovie = movieAssignedMembers.some(
                (m) => m.id === step.approverId,
              );
              return (
                <div
                  key={step.tier}
                  className="p-4 border border-slate-200 rounded-md space-y-3"
                >
                  <div className="font-mono text-[11px] font-semibold text-slate-500">
                    TIER {step.tier}
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">
                      Role Label
                    </label>
                    <input
                      value={step.roleLabel}
                      onChange={(e) => {
                        const next = [...hierarchyDraft];
                        next[idx] = {...step, roleLabel: e.target.value};
                        setHierarchyDraft(next);
                      }}
                      className="w-full h-8 px-2.5 rounded border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">
                      Assigned Reviewer
                    </label>
                    <select
                      disabled={movieAssignedMembers.length === 0}
                      value={approverInMovie ? step.approverId : ''}
                      onChange={(e) => {
                        const mem = movieAssignedMembers.find(
                          (m) => m.id === e.target.value,
                        );
                        if (mem) {
                          const next = [...hierarchyDraft];
                          next[idx] = {
                            ...step,
                            approverId: mem.id,
                            approverName: mem.name,
                            org: mem.org,
                          };
                          setHierarchyDraft(next);
                        }
                      }}
                      className="w-full h-8 px-2 rounded border border-slate-200 bg-white disabled:bg-slate-50 disabled:text-slate-400"
                    >
                      {!approverInMovie && (
                        <option value="">
                          {movieAssignedMembers.length === 0
                            ? 'No users assigned to this movie'
                            : 'Select movie-assigned reviewer...'}
                        </option>
                      )}
                      {movieAssignedMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.org} · {m.roleType})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => handleSaveHierarchy(false)}
              className="h-9 px-4 rounded border border-slate-200 text-slate-700 font-medium hover:bg-slate-50"
            >
              Save Project Defaults
            </button>
            <button
              type="button"
              onClick={() => handleSaveHierarchy(true)}
              className="h-9 px-4 rounded bg-slate-900 text-white font-medium hover:bg-slate-800"
            >
              Save & Apply to All Tasks
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
