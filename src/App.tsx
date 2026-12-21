/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AccessRoleConfig,
  AuthSessionPayload,
  AuthStatusPayload,
  canAccessSection,
  getAllowedSectionsForRole,
  MasterTask,
  MovieProject,
  NavSection,
  ProjectTask,
  TeamConfig,
  TeamMember,
} from '../shared/types';
import {AdminConsoleView} from './components/AdminConsoleView';
import {ApprovalQueueView} from './components/ApprovalQueueView';
import {LoginView} from './components/LoginView';
import {MasterLibraryView} from './components/MasterLibraryView';
import {OnboardingWizard} from './components/OnboardingWizard';
import {ProjectConfigView} from './components/ProjectConfigView';
import {ReportingDashboard} from './components/ReportingDashboard';
import {Sidebar} from './components/Sidebar';
import {TaskExecutionView} from './components/TaskExecutionView';
import {TopHeader} from './components/TopHeader';
import {api, setAuthToken} from './lib/api';

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusPayload | null>(null);
  const [currentUser, setCurrentUser] = useState<TeamMember | null>(null);
  const [authChecking, setAuthChecking] = useState(true);

  const [activeSection, setActiveSection] = useState<NavSection>('reporting');
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [teams, setTeams] = useState<TeamConfig[]>([]);
  const [accessRoles, setAccessRoles] = useState<AccessRoleConfig[]>([]);
  const [masterTasks, setMasterTasks] = useState<MasterTask[]>([]);
  const [productionHouses, setProductionHouses] = useState<string[]>([]);
  const [projects, setProjects] = useState<MovieProject[]>([]);
  const [projectTasks, setProjectTasks] = useState<ProjectTask[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const checkAuthStatus = useCallback(async () => {
    setAuthChecking(true);
    setLoadError('');
    try {
      const status = await api.authStatus();
      setAuthStatus(status);
    } catch (err) {
      setLoadError((err as Error).message);
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  const refreshData = useCallback(async () => {
    setLoading(true);
    try {
      setLoadError('');
      const data = await api.bootstrap();
      setCurrentUser(data.currentUser);
      setTeamMembers(data.teamMembers);
      setTeams(data.teams || []);
      setAccessRoles(data.accessRoles || []);
      setMasterTasks(data.masterTasks);
      setProductionHouses(data.productionHouses || []);
      setProjects(data.projects);
      setProjectTasks(data.projectTasks);
      setHasLoadedOnce(true);

      setSelectedProjectId((prev) =>
        prev && data.projects.some((p) => p.id === prev)
          ? prev
          : data.projects[0]?.id || '',
      );
      setActiveSection((prev) =>
        canAccessSection(data.currentUser.roleType, prev, data.accessRoles)
          ? prev
          : getAllowedSectionsForRole(
              data.currentUser.roleType,
              data.accessRoles,
            )[0] || 'reporting',
      );
    } catch (err) {
      setLoadError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  function handleAuthenticated(session: AuthSessionPayload) {
    setAuthToken(session.token);
    setCurrentUser(session.user);
    const defaultSection =
      getAllowedSectionsForRole(session.user.roleType, accessRoles)[0] ||
      'reporting';
    setActiveSection(defaultSection);
    refreshData();
  }

  function handleSignOut() {
    setAuthToken(null);
    setCurrentUser(null);
    setHasLoadedOnce(false);
    setTeamMembers([]);
    setTeams([]);
    setAccessRoles([]);
    setMasterTasks([]);
    setProductionHouses([]);
    setProjects([]);
    setProjectTasks([]);
    checkAuthStatus();
  }

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || projects[0],
    [projects, selectedProjectId],
  );

  const pendingApprovalCount = useMemo(
    () => projectTasks.filter((t) => t.status.startsWith('Pending')).length,
    [projectTasks],
  );

  const myAssignedCount = useMemo(
    () =>
      currentUser
        ? projectTasks.filter(
            (t) =>
              t.assigneeId === currentUser.id &&
              t.status !== 'Approved' &&
              t.status !== 'Completed',
          ).length
        : 0,
    [projectTasks, currentUser],
  );

  function handleNavigate(section: NavSection, projectId?: string) {
    if (
      !currentUser ||
      !canAccessSection(currentUser.roleType, section, accessRoles)
    ) {
      return;
    }
    if (projectId) {
      setSelectedProjectId(projectId);
    }
    setActiveSection(section);
  }

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (!currentUser) {
    if (!authStatus) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="bg-white border border-red-200 rounded-lg p-8 text-center space-y-3 max-w-md w-full">
            <p className="text-sm font-medium text-red-700">
              {loadError || 'Unable to connect to authentication service.'}
            </p>
            <button
              type="button"
              onClick={checkAuthStatus}
              className="h-9 px-4 rounded bg-slate-900 text-white text-xs font-medium"
            >
              Retry Connection
            </button>
          </div>
        </div>
      );
    }
    return (
      <LoginView
        authStatus={authStatus}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const userRole = currentUser.roleType;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={(sec) => handleNavigate(sec)}
        userRole={userRole}
        accessRoles={accessRoles}
        projects={projects}
        selectedProjectId={selectedProjectId}
        onSelectProject={(id) => {
          setSelectedProjectId(id);
          if (
            (activeSection === 'library' ||
              activeSection === 'onboarding' ||
              activeSection === 'admin') &&
            canAccessSection(userRole, 'configuration', accessRoles)
          ) {
            setActiveSection('configuration');
          }
        }}
        pendingApprovalCount={pendingApprovalCount}
        myAssignedCount={myAssignedCount}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopHeader
          activeSection={activeSection}
          selectedProject={selectedProject}
          currentUser={currentUser}
          accessRoles={accessRoles}
          onStartOnboarding={() => handleNavigate('onboarding')}
          onSignOut={handleSignOut}
        />

        <main className="flex-1 p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {loading && !hasLoadedOnce ? (
            <div className="space-y-6">
              <div className="h-8 w-72 bg-slate-200 rounded animate-pulse" />
              <div className="grid grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse"
                  />
                ))}
              </div>
              <div className="h-80 bg-white border border-slate-200 rounded-lg animate-pulse" />
            </div>
          ) : loadError && !hasLoadedOnce ? (
            <div className="bg-white border border-red-200 rounded-lg p-8 text-center space-y-3">
              <p className="text-sm font-medium text-red-700">{loadError}</p>
              <button
                type="button"
                onClick={refreshData}
                className="h-9 px-4 rounded bg-slate-900 text-white text-xs font-medium"
              >
                Retry Connection
              </button>
            </div>
          ) : (
            <>
              {loadError && hasLoadedOnce && (
                <div className="mb-4 p-3 rounded bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between gap-3">
                  <span>{loadError}</span>
                  <button
                    type="button"
                    onClick={refreshData}
                    className="px-2.5 py-1 rounded bg-white border border-red-200 font-medium hover:bg-red-100 shrink-0"
                  >
                    Retry Sync
                  </button>
                </div>
              )}
              {activeSection === 'reporting' &&
                canAccessSection(userRole, 'reporting', accessRoles) && (
                  <ReportingDashboard
                    projects={projects}
                    tasks={projectTasks}
                    productionHouses={productionHouses}
                    userRole={userRole}
                    accessRoles={accessRoles}
                    onNavigate={handleNavigate}
                    onRefresh={refreshData}
                  />
                )}

              {activeSection === 'library' &&
                canAccessSection(userRole, 'library', accessRoles) && (
                  <MasterLibraryView
                    masterTasks={masterTasks}
                    teamMembers={teamMembers}
                    teams={teams}
                    activeActorId={currentUser.id}
                    onRefresh={refreshData}
                  />
                )}

              {activeSection === 'onboarding' &&
                canAccessSection(userRole, 'onboarding', accessRoles) && (
                  <OnboardingWizard
                    masterTasks={masterTasks}
                    teamMembers={teamMembers}
                    productionHouses={productionHouses}
                    activeActorId={currentUser.id}
                    onComplete={async (newProjectId) => {
                      await refreshData();
                      setSelectedProjectId(newProjectId);
                      if (
                        canAccessSection(userRole, 'configuration', accessRoles)
                      ) {
                        setActiveSection('configuration');
                      } else {
                        setActiveSection('reporting');
                      }
                    }}
                  />
                )}

              {activeSection === 'configuration' &&
                canAccessSection(userRole, 'configuration', accessRoles) && (
                  <ProjectConfigView
                    projects={projects}
                    selectedProjectId={selectedProjectId}
                    onSelectProject={setSelectedProjectId}
                    tasks={projectTasks}
                    teamMembers={teamMembers}
                    productionHouses={productionHouses}
                    teams={teams}
                    accessRoles={accessRoles}
                    currentUser={currentUser}
                    currentUserRole={userRole}
                    activeActorId={currentUser.id}
                    onRefresh={refreshData}
                  />
                )}

              {activeSection === 'execution' &&
                canAccessSection(userRole, 'execution', accessRoles) && (
                  <TaskExecutionView
                    projects={projects}
                    tasks={projectTasks}
                    teams={teams}
                    selectedProjectId={selectedProjectId}
                    onSelectProject={setSelectedProjectId}
                    activeActor={currentUser}
                    onRefresh={refreshData}
                  />
                )}

              {activeSection === 'approvals' &&
                canAccessSection(userRole, 'approvals', accessRoles) && (
                  <ApprovalQueueView
                    projects={projects}
                    tasks={projectTasks}
                    accessRoles={accessRoles}
                    selectedProjectId={selectedProjectId}
                    activeActor={currentUser}
                    onRefresh={refreshData}
                  />
                )}

              {activeSection === 'admin' &&
                canAccessSection(userRole, 'admin', accessRoles) && (
                  <AdminConsoleView
                    currentUser={currentUser}
                    teamMembers={teamMembers}
                    projects={projects}
                    productionHouses={productionHouses}
                    teams={teams}
                    accessRoles={accessRoles}
                    onRefresh={refreshData}
                  />
                )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
