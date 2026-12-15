import {
  BarChart3,
  CheckSquare,
  Database,
  Film,
  FolderPlus,
  Library,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AccessRoleConfig,
  canAccessSection,
  MemberRoleType,
  MovieProject,
  NavSection,
} from '../../shared/types';

export type {NavSection};

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  userRole: MemberRoleType;
  accessRoles?: AccessRoleConfig[];
  projects: MovieProject[];
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
  pendingApprovalCount: number;
  myAssignedCount: number;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof BarChart3;
}> = [
  {id: 'reporting', label: 'Completion & Reports', icon: BarChart3},
  {id: 'library', label: 'Master Task Library', icon: Library},
  {id: 'onboarding', label: 'Movie Onboarding', icon: FolderPlus},
  {id: 'configuration', label: 'Project Configuration', icon: SlidersHorizontal},
  {id: 'execution', label: 'Task Execution', icon: CheckSquare},
  {id: 'approvals', label: 'Approval Queue', icon: ShieldCheck},
  {id: 'admin', label: 'Admin & DynamoDB', icon: Database},
];

export function Sidebar({
  activeSection,
  onSelectSection,
  userRole,
  accessRoles,
  projects,
  selectedProjectId,
  onSelectProject,
  pendingApprovalCount,
  myAssignedCount,
}: SidebarProps) {
  const visibleItems = NAV_ITEMS.filter((item) =>
    canAccessSection(userRole, item.id, accessRoles),
  );

  return (
    <aside className="w-64 shrink-0 bg-white border-r border-slate-200 flex flex-col min-h-screen">
      {/* Brand Wordmark */}
      <div className="h-16 px-6 flex items-center border-b border-slate-200">
        <button
          type="button"
          onClick={() => onSelectSection('reporting')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 rounded"
        >
          <div className="w-7 h-7 rounded bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
            <Film className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-slate-900 whitespace-nowrap">
            iHorse Pictures
          </span>
        </button>
      </div>

      {/* Role-Filtered Modules */}
      <div className="px-3 py-5 flex-1">
        <p className="px-3 mb-2 text-xs font-medium text-slate-400">
          {userRole} Workspace
        </p>
        <nav className="space-y-1" aria-label="Primary Navigation">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const count =
              item.id === 'approvals'
                ? pendingApprovalCount
                : item.id === 'execution'
                  ? myAssignedCount
                  : 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-sm rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white font-medium'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {count > 0 && (
                  <span
                    className={`text-xs font-mono tabular-nums ml-2 ${
                      active ? 'text-amber-300' : 'text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Active Movie Selector */}
        <div className="mt-8 pt-6 border-t border-slate-200 px-3">
          <p className="mb-2.5 text-xs font-medium text-slate-400">
            {userRole === 'Admin' ? 'Active Movie Slate' : 'Assigned Movies'}
          </p>
          <div className="space-y-1">
            {projects.length === 0 ? (
              <p className="text-xs text-slate-400 px-2.5 py-2">
                No movies assigned yet.
              </p>
            ) : (
              projects.map((proj) => {
                const isSelected = proj.id === selectedProjectId;
                return (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => onSelectProject(proj.id)}
                    className={`w-full text-left px-2.5 py-2 rounded-md transition-colors ${
                      isSelected
                        ? 'bg-slate-100 text-slate-900 font-medium'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <div className="text-sm truncate">{proj.title}</div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums truncate">
                      {proj.code} · {proj.releaseDate}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
