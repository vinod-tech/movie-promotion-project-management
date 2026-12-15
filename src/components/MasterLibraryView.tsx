import {Edit3, Plus, Search, Trash2, X} from 'lucide-react';
import {useMemo, useState} from 'react';
import {
  ApprovalTierLevel,
  CAMPAIGN_PHASES,
  CampaignPhase,
  ChecklistSubItem,
  DEFAULT_TEAMS,
  MasterTask,
  OrganizationTeam,
  TaskPriority,
  TeamConfig,
  TeamMember,
} from '../../shared/types';
import {api} from '../lib/api';
import {PriorityText} from './StatusText';

interface MasterLibraryViewProps {
  masterTasks: MasterTask[];
  teamMembers: TeamMember[];
  teams?: TeamConfig[];
  activeActorId: string;
  onRefresh: () => Promise<void>;
}

interface EditorState {
  id?: string;
  code: string;
  title: string;
  phase: CampaignPhase;
  description: string;
  defaultTeam: OrganizationTeam;
  defaultOffsetDays: number;
  priority: TaskPriority;
  approvalTiers: ApprovalTierLevel;
  checklist: ChecklistSubItem[];
}

const EMPTY_EDITOR: EditorState = {
  code: '',
  title: '',
  phase: 'Pre-Release & Teaser',
  description: '',
  defaultTeam: 'iHorse',
  defaultOffsetDays: -45,
  priority: 'High',
  approvalTiers: 2,
  checklist: [{id: 'chk-1', label: '', required: true}],
};

export function MasterLibraryView({
  masterTasks,
  teamMembers,
  teams,
  activeActorId,
  onRefresh,
}: MasterLibraryViewProps) {
  const teamNames =
    teams && teams.length > 0 ? teams.map((t) => t.name) : DEFAULT_TEAMS;
  const [phaseFilter, setPhaseFilter] = useState<string>('all');
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const filtered = useMemo(() => {
    return masterTasks.filter((mt) => {
      if (phaseFilter !== 'all' && mt.phase !== phaseFilter) return false;
      if (teamFilter !== 'all' && mt.defaultTeam !== teamFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          mt.title.toLowerCase().includes(q) ||
          mt.code.toLowerCase().includes(q) ||
          mt.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [masterTasks, phaseFilter, teamFilter, search]);

  function openEdit(mt: MasterTask) {
    setError('');
    setEditor({
      id: mt.id,
      code: mt.code,
      title: mt.title,
      phase: mt.phase,
      description: mt.description,
      defaultTeam: mt.defaultTeam,
      defaultOffsetDays: mt.defaultOffsetDays,
      priority: mt.priority,
      approvalTiers: mt.approvalTiers,
      checklist:
        mt.checklist.length > 0
          ? mt.checklist.map((c) => ({...c}))
          : [{id: `chk-${Date.now()}`, label: '', required: true}],
    });
  }

  function openNew() {
    setError('');
    setEditor({
      ...EMPTY_EDITOR,
      code: `CUS-${100 + masterTasks.length + 1}`,
      checklist: [{id: `chk-${Date.now()}`, label: '', required: true}],
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editor) return;
    setError('');
    setSaving(true);

    try {
      const cleanedChecklist = editor.checklist.filter(
        (c) => c.label.trim().length > 0,
      );
      const lead = teamMembers.find((m) => m.roleType === 'Team Lead');
      const director = teamMembers.find(
        (m) => m.roleType === 'Creative Director',
      );
      const exec = teamMembers.find((m) => m.roleType === 'Executive Approver');

      const defaultApprovers = [
        {
          tier: 1 as const,
          roleLabel: 'Campaign / Unit Lead',
          org: 'iHorse' as const,
          approverId: lead?.id || 'mem-ih-lead',
          approverName: lead?.name || 'Arjun Deshmukh',
        },
        {
          tier: 2 as const,
          roleLabel: 'iHorse Creative Director',
          org: 'iHorse' as const,
          approverId: director?.id || 'mem-ih-exec',
          approverName: director?.name || 'Meera Nair',
        },
        {
          tier: 3 as const,
          roleLabel: 'Production Executive Sign-Off',
          org: 'Production' as const,
          approverId: exec?.id || 'mem-prod-exec',
          approverName: exec?.name || 'Elena Vance',
        },
      ].slice(0, editor.approvalTiers);

      if (editor.id) {
        await api.updateMasterTask(
          editor.id,
          {
            code: editor.code,
            title: editor.title,
            phase: editor.phase,
            description: editor.description,
            defaultTeam: editor.defaultTeam,
            defaultOffsetDays: editor.defaultOffsetDays,
            priority: editor.priority,
            approvalTiers: editor.approvalTiers,
            defaultApprovers,
            checklist: cleanedChecklist,
          },
          activeActorId,
        );
      } else {
        await api.createMasterTask(
          {
            code: editor.code,
            title: editor.title,
            phase: editor.phase,
            description: editor.description,
            defaultTeam: editor.defaultTeam,
            defaultOffsetDays: editor.defaultOffsetDays,
            priority: editor.priority,
            approvalTiers: editor.approvalTiers,
            defaultApprovers,
            checklist: cleanedChecklist,
          },
          activeActorId,
        );
      }
      await onRefresh();
      setEditor(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.deleteMasterTask(id, activeActorId);
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Master Task & Checklist Library
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Standardized promotional templates, deliverable checklists, and SLA offsets reusable across all movie campaigns.
          </p>
        </div>

        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Master Template</span>
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPhaseFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              phaseFilter === 'all'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            All Phases ({masterTasks.length})
          </button>
          {CAMPAIGN_PHASES.map((phase) => (
            <button
              key={phase}
              type="button"
              onClick={() => setPhaseFilter(phase)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                phaseFilter === phase
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {phase}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Filter by default team"
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-700"
          >
            <option value="all">All Teams</option>
            {teamNames.map((tName) => (
              <option key={tName} value={tName}>
                {tName} Team
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search template..."
              className="h-8 pl-8 pr-3 w-48 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>
        </div>
      </div>

      {/* Master Templates Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                <th className="py-3 px-4">Code</th>
                <th className="py-3 px-4">Template Title & Checklist</th>
                <th className="py-3 px-4">Phase</th>
                <th className="py-3 px-3">Default Owner</th>
                <th className="py-3 px-3">Release SLA</th>
                <th className="py-3 px-3">Priority</th>
                <th className="py-3 px-3">Hierarchy</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    No master task templates match your filter.
                  </td>
                </tr>
              ) : (
                filtered.map((mt) => (
                  <tr key={mt.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono tabular-nums font-medium text-slate-700 whitespace-nowrap">
                      {mt.code}
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <div className="font-medium text-slate-900">
                        {mt.title}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                        {mt.checklist.length} deliverables (
                        {mt.checklist.filter((c) => c.required).length}{' '}
                        mandatory) · {mt.description}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {mt.phase}
                    </td>
                    <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                      {mt.defaultTeam}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {mt.defaultOffsetDays >= 0
                        ? `T+${mt.defaultOffsetDays}d`
                        : `T${mt.defaultOffsetDays}d`}
                    </td>
                    <td className="py-3 px-3">
                      <PriorityText priority={mt.priority} />
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {mt.approvalTiers === 0
                        ? '0-Tier (Direct)'
                        : `${mt.approvalTiers}-Tier`}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(mt)}
                          aria-label={`Edit ${mt.title}`}
                          className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(mt.id)}
                          aria-label={`Delete ${mt.title}`}
                          className="p-1.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Editor Modal */}
      {editor && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {editor.id
                  ? 'Edit Master Task Template'
                  : 'Create Master Task Template'}
              </h2>
              <button
                type="button"
                onClick={() => setEditor(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSave}
              className="p-6 overflow-y-auto space-y-4 text-xs"
            >
              {error && (
                <div className="p-3 rounded bg-red-50 border border-red-200 text-red-700">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Template Code
                  </label>
                  <input
                    required
                    value={editor.code}
                    onChange={(e) =>
                      setEditor({...editor, code: e.target.value})
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">
                    Task Title
                  </label>
                  <input
                    required
                    value={editor.title}
                    onChange={(e) =>
                      setEditor({...editor, title: e.target.value})
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">
                    Campaign Phase
                  </label>
                  <select
                    value={editor.phase}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        phase: e.target.value as CampaignPhase,
                      })
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200 bg-white"
                  >
                    {CAMPAIGN_PHASES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Default Team
                  </label>
                  <select
                    value={editor.defaultTeam}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        defaultTeam: e.target.value as OrganizationTeam,
                      })
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200 bg-white"
                  >
                    {teamNames.map((tName) => (
                      <option key={tName} value={tName}>
                        {tName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    SLA Offset (Days)
                  </label>
                  <input
                    type="number"
                    min={-365}
                    max={365}
                    value={editor.defaultOffsetDays}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        defaultOffsetDays: Number(e.target.value),
                      })
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Priority
                  </label>
                  <select
                    value={editor.priority}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        priority: e.target.value as TaskPriority,
                      })
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200 bg-white"
                  >
                    <option value="Critical">Critical</option>
                    <option value="High">High</option>
                    <option value="Standard">Standard</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Approval Hierarchy Depth
                  </label>
                  <select
                    value={editor.approvalTiers}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        approvalTiers: Number(
                          e.target.value,
                        ) as ApprovalTierLevel,
                      })
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200 bg-white"
                  >
                    <option value={0}>0-Tier (No Approval Required)</option>
                    <option value={1}>1-Tier (Team Lead Only)</option>
                    <option value={2}>2-Tier (Lead + Creative Director)</option>
                    <option value={3}>
                      3-Tier (Lead + Creative Director + Producer Exec)
                    </option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Execution Guidelines
                </label>
                <textarea
                  rows={2}
                  value={editor.description}
                  onChange={(e) =>
                    setEditor({...editor, description: e.target.value})
                  }
                  className="w-full p-3 rounded border border-slate-200"
                />
              </div>

              {/* Checklist Builder */}
              <div className="pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-medium text-slate-900">
                    Standard Deliverable Checklist
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditor({
                        ...editor,
                        checklist: [
                          ...editor.checklist,
                          {
                            id: `chk-${Date.now()}`,
                            label: '',
                            required: true,
                          },
                        ],
                      })
                    }
                    className="text-xs font-medium text-slate-700 hover:text-slate-900"
                  >
                    + Add Checklist Item
                  </button>
                </div>
                <div className="space-y-2">
                  {editor.checklist.map((item, idx) => (
                    <div key={item.id} className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Deliverable requirement..."
                        value={item.label}
                        onChange={(e) => {
                          const next = [...editor.checklist];
                          next[idx] = {...item, label: e.target.value};
                          setEditor({...editor, checklist: next});
                        }}
                        className="flex-1 h-8 px-3 rounded border border-slate-200"
                      />
                      <label className="flex items-center gap-1.5 text-slate-600 whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={item.required}
                          onChange={(e) => {
                            const next = [...editor.checklist];
                            next[idx] = {...item, required: e.target.checked};
                            setEditor({...editor, checklist: next});
                          }}
                        />
                        <span>Required</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const next = editor.checklist.filter(
                            (_, i) => i !== idx,
                          );
                          setEditor({...editor, checklist: next});
                        }}
                        className="p-1 text-slate-400 hover:text-red-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditor(null)}
                  className="h-9 px-4 rounded border border-slate-200 text-slate-700 font-medium hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
