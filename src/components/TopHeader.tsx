import {LogOut, Plus} from 'lucide-react';
import {
  AccessRoleConfig,
  canAccessSection,
  MovieProject,
  NavSection,
  TeamMember,
} from '../../shared/types';

interface TopHeaderProps {
  activeSection: NavSection;
  selectedProject?: MovieProject;
  currentUser: TeamMember;
  accessRoles?: AccessRoleConfig[];
  onStartOnboarding: () => void;
  onSignOut: () => void;
}

const SECTION_LABELS: Record<NavSection, string> = {
  reporting: 'Completion & Reporting',
  library: 'Master Task & Checklist Library',
  onboarding: 'Movie Onboarding',
  configuration: 'Project Configuration',
  execution: 'Task Assignment & Execution',
  approvals: 'Hierarchical Review & Approval',
  admin: 'Admin Access Control & DynamoDB',
};

export function TopHeader({
  activeSection,
  selectedProject,
  currentUser,
  accessRoles,
  onStartOnboarding,
  onSignOut,
}: TopHeaderProps) {
  const canOnboard = canAccessSection(
    currentUser.roleType,
    'onboarding',
    accessRoles,
  );

  return (
    <header className="h-16 bg-white border-b border-slate-200 px-6 lg:px-8 flex items-center justify-between gap-6 shrink-0">
      {/* Breadcrumb Trail */}
      <div className="flex items-center gap-2 text-sm min-w-0">
        <span className="text-slate-400 whitespace-nowrap">
          Promotion Slate
        </span>
        <span className="text-slate-300" aria-hidden="true">
          /
        </span>
        <span className="font-medium text-slate-900 truncate">
          {SECTION_LABELS[activeSection]}
        </span>
        {selectedProject &&
          (activeSection === 'configuration' ||
            activeSection === 'execution' ||
            activeSection === 'approvals') && (
            <>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="text-slate-600 truncate max-w-[220px]">
                {selectedProject.title}
              </span>
            </>
          )}
      </div>

      {/* Right Actions: Authenticated Profile, Sign Out, Primary Action */}
      <div className="flex items-center gap-4 shrink-0">
        <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap">
          <span className="font-medium text-slate-900">{currentUser.name}</span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span>
            {currentUser.org} · {currentUser.roleType}
          </span>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign Out</span>
        </button>

        {canOnboard && (
          <button
            type="button"
            onClick={onStartOnboarding}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Onboard Movie</span>
          </button>
        )}
      </div>
    </header>
  );
}
