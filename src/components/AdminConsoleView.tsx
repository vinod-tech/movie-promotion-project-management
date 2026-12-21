import {
  Activity,
  Database,
  Edit3,
  KeyRound,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UploadCloud,
  UserPlus,
  Users,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AccessRoleConfig,
  ALL_MEMBER_ROLES,
  ALL_NAV_SECTIONS,
  DEFAULT_TEAMS,
  DynamoInspectPayload,
  getAllowedSectionsForRole,
  getMemberProductionHouses,
  MemberRoleType,
  MovieProject,
  NAV_SECTION_LABELS,
  NavSection,
  normalizeProductionHouse,
  OrganizationTeam,
  TeamConfig,
  TeamMember,
} from '../../shared/types';
import {api} from '../lib/api';

interface AdminConsoleViewProps {
  currentUser: TeamMember;
  teamMembers: TeamMember[];
  projects: MovieProject[];
  productionHouses: string[];
  teams: TeamConfig[];
  accessRoles: AccessRoleConfig[];
  onRefresh: () => Promise<void>;
}

const APPROVAL_LIMIT_LABELS: Record<0 | 1 | 2 | 3, string> = {
  0: 'No Approval Authority (Executor)',
  1: 'Up to Tier 1 (Lead Review)',
  2: 'Up to Tier 2 (Creative Director)',
  3: 'Up to Tier 3 (Final Executive Sign-Off)',
};

export function AdminConsoleView({
  currentUser,
  teamMembers,
  projects,
  productionHouses,
  teams,
  accessRoles,
  onRefresh,
}: AdminConsoleViewProps) {
  const [activeTab, setActiveTab] = useState<'users' | 'org' | 'dynamodb'>(
    'users',
  );
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const teamNames = useMemo(
    () => (teams.length > 0 ? teams.map((t) => t.name) : DEFAULT_TEAMS),
    [teams],
  );
  const roleNames = useMemo(
    () =>
      accessRoles.length > 0
        ? accessRoles.map((r) => r.name)
        : ALL_MEMBER_ROLES,
    [accessRoles],
  );

  // New user creation form
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [email, setEmail] = useState('');
  const [org, setOrg] = useState<OrganizationTeam>(teamNames[0] || 'iHorse');
  const [roleType, setRoleType] = useState<MemberRoleType>('Executor');
  const [password, setPassword] = useState('');
  const [assignedHouses, setAssignedHouses] = useState<string[]>([]);
  const [customHouseInput, setCustomHouseInput] = useState('');
  const [creating, setCreating] = useState(false);

  // Inline Edit User state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserName, setEditUserName] = useState('');
  const [editUserTitle, setEditUserTitle] = useState('');
  const [editUserEmail, setEditUserEmail] = useState('');
  const [editUserOrg, setEditUserOrg] = useState<OrganizationTeam>('iHorse');
  const [editUserRole, setEditUserRole] = useState<MemberRoleType>('Executor');
  const [editUserHouses, setEditUserHouses] = useState<string[]>([]);
  const [editCustomHouseInput, setEditCustomHouseInput] = useState('');
  const [editUserPassword, setEditUserPassword] = useState('');
  const [savingUserEdit, setSavingUserEdit] = useState(false);

  // Set/Reset password inline state
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  // Teams CRUD state
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamDesc, setNewTeamDesc] = useState('');
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editTeamName, setEditTeamName] = useState('');
  const [editTeamDesc, setEditTeamDesc] = useState('');

  // Access Roles CRUD state
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleSections, setNewRoleSections] = useState<NavSection[]>([
    'reporting',
    'execution',
  ]);
  const [newRoleTierLimit, setNewRoleTierLimit] = useState<0 | 1 | 2 | 3>(0);
  const [creatingRole, setCreatingRole] = useState(false);
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [editRoleName, setEditRoleName] = useState('');
  const [editRoleSections, setEditRoleSections] = useState<NavSection[]>([]);
  const [editRoleTierLimit, setEditRoleTierLimit] = useState<0 | 1 | 2 | 3>(0);

  // DynamoDB Inspector state
  const [dynamoInfo, setDynamoInfo] = useState<DynamoInspectPayload | null>(
    null,
  );
  const [loadingDynamo, setLoadingDynamo] = useState(false);
  const [seedingDynamo, setSeedingDynamo] = useState(false);
  const [entityFilter, setEntityFilter] = useState<string>('ALL');
  const [testResult, setTestResult] = useState<string>('');

  const houseStats = useMemo(() => {
    const movieCounts = new Map<string, number>();
    const canonicalNames = new Map<string, string>();
    const register = (raw: string | undefined) => {
      const trimmed = (raw || '').trim();
      const norm = normalizeProductionHouse(trimmed);
      if (trimmed && !canonicalNames.has(norm)) {
        canonicalNames.set(norm, trimmed);
      }
    };
    for (const h of productionHouses) register(h);
    for (const p of projects) {
      register(p.productionHouse);
      const norm = normalizeProductionHouse(p.productionHouse);
      if (norm) {
        movieCounts.set(norm, (movieCounts.get(norm) || 0) + 1);
      }
    }
    for (const m of teamMembers) {
      for (const h of getMemberProductionHouses(m, projects)) {
        register(h);
      }
    }
    for (const h of assignedHouses) register(h);
    for (const h of editUserHouses) register(h);

    const list = Array.from(canonicalNames.values()).sort((a, b) =>
      a.localeCompare(b),
    );
    return {list, movieCounts};
  }, [productionHouses, projects, teamMembers, assignedHouses, editUserHouses]);

  useEffect(() => {
    if (!teamNames.includes(org) && teamNames[0]) {
      setOrg(teamNames[0]);
    }
  }, [teamNames, org]);

  useEffect(() => {
    if (!roleNames.includes(roleType) && roleNames[0]) {
      setRoleType(roleNames[0]);
    }
  }, [roleNames, roleType]);

  const loadDynamoInspect = useCallback(async () => {
    setLoadingDynamo(true);
    setError('');
    try {
      const data = await api.inspectDynamoDB();
      setDynamoInfo(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingDynamo(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'dynamodb') {
      loadDynamoInspect();
    }
  }, [activeTab, loadDynamoInspect]);

  function toggleHouseSelection(
    list: string[],
    setList: (next: string[]) => void,
    house: string,
  ) {
    const norm = normalizeProductionHouse(house);
    const exists = list.some((h) => normalizeProductionHouse(h) === norm);
    setList(
      exists
        ? list.filter((h) => normalizeProductionHouse(h) !== norm)
        : [...list, house],
    );
  }

  function addCustomHouseToSelection(
    rawInput: string,
    clearInput: () => void,
    list: string[],
    setList: (next: string[]) => void,
  ) {
    const trimmed = rawInput.trim();
    if (!trimmed) return;
    const norm = normalizeProductionHouse(trimmed);
    if (!list.some((h) => normalizeProductionHouse(h) === norm)) {
      const canonical =
        houseStats.list.find((h) => normalizeProductionHouse(h) === norm) ||
        trimmed;
      setList([...list, canonical]);
    }
    clearInput();
  }

  function startEditUser(mem: TeamMember) {
    setError('');
    setFeedback('');
    setResetUserId(null);
    if (editingUserId === mem.id) {
      setEditingUserId(null);
      return;
    }
    setEditingUserId(mem.id);
    setEditUserName(mem.name);
    setEditUserTitle(mem.title);
    setEditUserEmail(mem.email);
    setEditUserOrg(mem.org);
    setEditUserRole(mem.roleType);
    setEditUserHouses(getMemberProductionHouses(mem, projects));
    setEditCustomHouseInput('');
    setEditUserPassword('');
  }

  async function handleSaveUserEdit(memberId: string) {
    setError('');
    setFeedback('');
    if (editUserPassword && editUserPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    setSavingUserEdit(true);
    try {
      await api.updateAdminUser(memberId, {
        name: editUserName.trim(),
        title: editUserTitle.trim(),
        email: editUserEmail.trim(),
        org: editUserOrg,
        roleType: editUserRole,
        assignedProductionHouses: editUserHouses,
        ...(editUserPassword ? {password: editUserPassword} : {}),
      });
      setEditingUserId(null);
      setEditUserPassword('');
      setEditCustomHouseInput('');
      setFeedback('User account and Production House access saved to DynamoDB.');
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingUserEdit(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    if (password && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setCreating(true);
    try {
      await api.createAdminUser({
        name: name.trim(),
        title: title.trim(),
        email: email.trim(),
        org,
        roleType,
        assignedProductionHouses: assignedHouses,
        ...(password ? {password} : {}),
      });
      setName('');
      setTitle('');
      setEmail('');
      setPassword('');
      setAssignedHouses([]);
      setCustomHouseInput('');
      setFeedback('Team member created and written to DynamoDB.');
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function handleRoleChange(member: TeamMember, nextRole: MemberRoleType) {
    setError('');
    setFeedback('');
    try {
      await api.updateAdminUser(member.id, {roleType: nextRole});
      setFeedback(`Updated role for ${member.name} to ${nextRole}.`);
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleSetPassword(memberId: string) {
    setError('');
    setFeedback('');
    if (resetPasswordVal.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    try {
      await api.updateAdminUser(memberId, {password: resetPasswordVal});
      setResetUserId(null);
      setResetPasswordVal('');
      setFeedback('Password hash updated in DynamoDB.');
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDeleteUser(member: TeamMember) {
    setError('');
    setFeedback('');
    try {
      await api.deleteAdminUser(member.id);
      setFeedback(`Removed ${member.name} from DynamoDB.`);
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  // Team CRUD Handlers
  async function handleCreateTeam(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    setCreatingTeam(true);
    try {
      await api.createAdminTeam({
        name: newTeamName.trim(),
        description: newTeamDesc.trim(),
      });
      setNewTeamName('');
      setNewTeamDesc('');
      setFeedback('Team created in DynamoDB.');
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreatingTeam(false);
    }
  }

  async function handleSaveTeamEdit(teamId: string) {
    setError('');
    setFeedback('');
    try {
      await api.updateAdminTeam(teamId, {
        name: editTeamName.trim(),
        description: editTeamDesc.trim(),
      });
      setEditingTeamId(null);
      setFeedback('Team updated and synced across projects/members.');
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDeleteTeam(team: TeamConfig) {
    setError('');
    setFeedback('');
    try {
      await api.deleteAdminTeam(team.id);
      setFeedback(`Deleted team "${team.name}".`);
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  // Access Role CRUD Handlers
  function toggleSectionSelection(
    list: NavSection[],
    setList: (next: NavSection[]) => void,
    sec: NavSection,
  ) {
    setList(
      list.includes(sec) ? list.filter((s) => s !== sec) : [...list, sec],
    );
  }

  async function handleCreateRole(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setFeedback('');
    setCreatingRole(true);
    try {
      await api.createAdminRole({
        name: newRoleName.trim(),
        allowedSections: newRoleSections,
        approvalTierLimit: newRoleTierLimit,
      });
      setNewRoleName('');
      setNewRoleSections(['reporting', 'execution']);
      setNewRoleTierLimit(0);
      setFeedback('Access role created in DynamoDB.');
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreatingRole(false);
    }
  }

  async function handleSaveRoleEdit(roleId: string) {
    setError('');
    setFeedback('');
    try {
      await api.updateAdminRole(roleId, {
        name: editRoleName.trim(),
        allowedSections: editRoleSections,
        approvalTierLimit: editRoleTierLimit,
      });
      setEditingRoleId(null);
      setFeedback('Access role permissions saved to DynamoDB.');
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDeleteRole(role: AccessRoleConfig) {
    setError('');
    setFeedback('');
    try {
      await api.deleteAdminRole(role.id);
      setFeedback(`Deleted access role "${role.name}".`);
      await onRefresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  // DynamoDB Inspector Handlers
  async function handleTestDynamoReadWrite() {
    setError('');
    setTestResult('');
    try {
      const res = await api.testDynamoDB();
      setTestResult(
        `Verified live PutItem / GetItem / DeleteItem on ${res.tableName} (${res.storageMode}) in ${res.latencyMs}ms.`,
      );
      await loadDynamoInspect();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleSeedDynamo() {
    setError('');
    setTestResult('');
    setSeedingDynamo(true);
    try {
      const res = await api.seedDynamoDB();
      setTestResult(
        `Synced ${res.totalItems} records into ${res.tableName} (${res.storageMode}).`,
      );
      await Promise.all([loadDynamoInspect(), onRefresh()]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSeedingDynamo(false);
    }
  }

  const visibleRecords =
    dynamoInfo?.records.filter(
      (r) => entityFilter === 'ALL' || r.entityType === entityFilter,
    ) || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Admin Access Control & DynamoDB
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage users, Production House access, teams, access roles, and inspect live DynamoDB records.
          </p>
        </div>

        <div className="flex flex-wrap items-center p-1 bg-slate-100 rounded-md w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'users'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Users & Assignments ({teamMembers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('org')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'org'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Teams & Access Roles ({teams.length}/{accessRoles.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('dynamodb')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'dynamodb'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            DynamoDB Table Inspector
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">
          {feedback}
        </div>
      )}

      {/* TAB 1: Users, Roles & Movie Assignments */}
      {activeTab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start text-xs">
          {/* Directory & Role Assignment Table */}
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                User Accounts, Roles & Production House Access
              </h2>
              <p className="text-slate-500 mt-0.5">
                Assign Production Houses to non-admin users so their login automatically grants access to all movies under those Production Houses.
              </p>
            </div>

            <div className="divide-y divide-slate-200">
              {teamMembers.map((mem) => {
                const isSelf = mem.id === currentUser.id;
                const isResetting = resetUserId === mem.id;
                const isEditing = editingUserId === mem.id;
                const allowedMenus = getAllowedSectionsForRole(
                  mem.roleType,
                  accessRoles,
                );
                const memberHouses = getMemberProductionHouses(mem, projects);
                const matchingMovieCount = projects.filter((p) =>
                  memberHouses.some(
                    (h) =>
                      normalizeProductionHouse(h) ===
                      normalizeProductionHouse(p.productionHouse),
                  ),
                ).length;

                return (
                  <div key={mem.id} className="p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 text-sm">
                          {mem.name}{' '}
                          {isSelf && (
                            <span className="text-xs font-normal text-slate-500">
                              (You)
                            </span>
                          )}
                        </div>
                        <div className="text-slate-500 truncate">
                          {mem.title} · {mem.email} · {mem.org}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Production Houses:{' '}
                          <span className="font-medium text-slate-700">
                            {mem.roleType === 'Admin'
                              ? 'All Production Houses (Admin Access)'
                              : memberHouses.length > 0
                                ? `${memberHouses.join(', ')} (${matchingMovieCount} ${matchingMovieCount === 1 ? 'movie' : 'movies'})`
                                : 'None assigned'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Menus: {allowedMenus.join(', ')} ·{' '}
                          <span
                            className={
                              mem.hasPassword
                                ? 'text-emerald-700 font-medium'
                                : 'text-amber-700 font-medium'
                            }
                          >
                            {mem.hasPassword
                              ? 'Password Set'
                              : 'Password Not Set'}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <select
                          aria-label={`Role for ${mem.name}`}
                          value={mem.roleType}
                          onChange={(e) =>
                            handleRoleChange(
                              mem,
                              e.target.value as MemberRoleType,
                            )
                          }
                          className="h-8 px-2.5 rounded border border-slate-200 bg-white text-xs font-medium text-slate-800"
                        >
                          {roleNames.map((role) => (
                            <option key={role} value={role}>
                              {role}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => startEditUser(mem)}
                          className={`inline-flex items-center gap-1 h-8 px-2.5 rounded border whitespace-nowrap ${
                            isEditing
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingUserId(null);
                            setResetUserId(isResetting ? null : mem.id);
                            setResetPasswordVal('');
                          }}
                          className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Set Password</span>
                        </button>

                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(mem)}
                            aria-label={`Delete ${mem.name}`}
                            className="p-1.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isEditing && (
                      <div className="p-4 rounded-md bg-slate-50 border border-slate-200 space-y-3">
                        <div className="font-semibold text-slate-900">
                          Edit User Account · {mem.name}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-slate-600 mb-1">
                              Full Name
                            </label>
                            <input
                              value={editUserName}
                              onChange={(e) => setEditUserName(e.target.value)}
                              className="w-full h-8 px-2.5 rounded border border-slate-200 bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-600 mb-1">
                              Job Title
                            </label>
                            <input
                              value={editUserTitle}
                              onChange={(e) => setEditUserTitle(e.target.value)}
                              className="w-full h-8 px-2.5 rounded border border-slate-200 bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-600 mb-1">
                              Work Email
                            </label>
                            <input
                              type="email"
                              value={editUserEmail}
                              onChange={(e) => setEditUserEmail(e.target.value)}
                              className="w-full h-8 px-2.5 rounded border border-slate-200 bg-white"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-slate-600 mb-1">
                              Team
                            </label>
                            <select
                              value={editUserOrg}
                              onChange={(e) =>
                                setEditUserOrg(e.target.value as OrganizationTeam)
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
                              value={editUserRole}
                              onChange={(e) =>
                                setEditUserRole(e.target.value as MemberRoleType)
                              }
                              className="w-full h-8 px-2 rounded border border-slate-200 bg-white"
                            >
                              {roleNames.map((role) => (
                                <option key={role} value={role}>
                                  {role}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-slate-600 mb-1">
                              Reset Password (Optional)
                            </label>
                            <input
                              type="password"
                              value={editUserPassword}
                              onChange={(e) =>
                                setEditUserPassword(e.target.value)
                              }
                              placeholder="Min 8 chars to update"
                              className="w-full h-8 px-2.5 rounded border border-slate-200 bg-white"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-slate-600 font-medium">
                              Assigned Production Houses ({editUserHouses.length})
                            </label>
                            <div className="flex items-center gap-2 text-[11px]">
                              <button
                                type="button"
                                onClick={() => setEditUserHouses(houseStats.list)}
                                className="text-slate-600 hover:text-slate-900 underline"
                              >
                                Select All
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditUserHouses([])}
                                className="text-slate-500 hover:text-slate-900 underline"
                              >
                                Clear
                              </button>
                            </div>
                          </div>
                          <div className="max-h-32 overflow-y-auto border border-slate-200 rounded divide-y divide-slate-100 bg-white">
                            {houseStats.list.length === 0 ? (
                              <div className="px-2.5 py-2 text-slate-400">
                                No Production Houses found yet. Add one below.
                              </div>
                            ) : (
                              houseStats.list.map((house) => {
                                const norm = normalizeProductionHouse(house);
                                const count = houseStats.movieCounts.get(norm) || 0;
                                const checked = editUserHouses.some(
                                  (h) => normalizeProductionHouse(h) === norm,
                                );
                                return (
                                  <label
                                    key={house}
                                    className="flex items-center gap-2 px-2.5 py-1.5 cursor-pointer hover:bg-slate-50"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        toggleHouseSelection(
                                          editUserHouses,
                                          setEditUserHouses,
                                          house,
                                        )
                                      }
                                    />
                                    <span className="text-slate-800 truncate">
                                      {house}{' '}
                                      <span className="text-slate-400 font-mono">
                                        ({count} {count === 1 ? 'movie' : 'movies'})
                                      </span>
                                    </span>
                                  </label>
                                );
                              })
                            )}
                          </div>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <input
                              value={editCustomHouseInput}
                              onChange={(e) =>
                                setEditCustomHouseInput(e.target.value)
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  addCustomHouseToSelection(
                                    editCustomHouseInput,
                                    () => setEditCustomHouseInput(''),
                                    editUserHouses,
                                    setEditUserHouses,
                                  );
                                }
                              }}
                              placeholder="Add new Production House..."
                              className="flex-1 h-7 px-2 rounded border border-slate-200 bg-white text-[11px]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                addCustomHouseToSelection(
                                  editCustomHouseInput,
                                  () => setEditCustomHouseInput(''),
                                  editUserHouses,
                                  setEditUserHouses,
                                )
                              }
                              className="h-7 px-2.5 rounded border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              + Add
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingUserId(null)}
                            className="h-8 px-3 rounded border border-slate-200 bg-white text-slate-600"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={savingUserEdit}
                            onClick={() => handleSaveUserEdit(mem.id)}
                            className="h-8 px-4 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
                          >
                            {savingUserEdit ? 'Saving...' : 'Save User Changes'}
                          </button>
                        </div>
                      </div>
                    )}

                    {isResetting && (
                      <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                        <input
                          type="password"
                          value={resetPasswordVal}
                          onChange={(e) => setResetPasswordVal(e.target.value)}
                          placeholder="New password (min 8 chars)"
                          className="flex-1 h-8 px-3 rounded border border-slate-200"
                        />
                        <button
                          type="button"
                          onClick={() => handleSetPassword(mem.id)}
                          className="h-8 px-3 rounded bg-slate-900 text-white font-medium hover:bg-slate-800"
                        >
                          Save Password
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetUserId(null)}
                          className="h-8 px-3 rounded border border-slate-200 text-slate-600"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Provision New Account */}
          <form
            onSubmit={handleCreateUser}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <UserPlus className="w-4 h-4" />
              <span>Provision User Account</span>
            </div>

            <div>
              <label className="block text-slate-600 mb-1">Full Name *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Priya Verma"
                className="w-full h-8 px-2.5 rounded border border-slate-200"
              />
            </div>

            <div>
              <label className="block text-slate-600 mb-1">Job Title *</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Trailer Marketing Lead"
                className="w-full h-8 px-2.5 rounded border border-slate-200"
              />
            </div>

            <div>
              <label className="block text-slate-600 mb-1">Work Email *</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="priya@ihorsepictures.com"
                className="w-full h-8 px-2.5 rounded border border-slate-200"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-600 mb-1">Team</label>
                <select
                  value={org}
                  onChange={(e) => setOrg(e.target.value as OrganizationTeam)}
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
                <label className="block text-slate-600 mb-1">Access Role</label>
                <select
                  value={roleType}
                  onChange={(e) =>
                    setRoleType(e.target.value as MemberRoleType)
                  }
                  className="w-full h-8 px-2 rounded border border-slate-200 bg-white"
                >
                  {roleNames.map((role) => (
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
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 chars (optional)"
                className="w-full h-8 px-2.5 rounded border border-slate-200"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-slate-600">
                  Assigned Production Houses ({assignedHouses.length})
                </label>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAssignedHouses(houseStats.list)}
                    className="text-slate-600 hover:text-slate-900 underline"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignedHouses([])}
                    className="text-slate-500 hover:text-slate-900 underline"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="max-h-32 overflow-y-auto border border-slate-200 rounded divide-y divide-slate-100 bg-slate-50/40">
                {houseStats.list.length === 0 ? (
                  <div className="px-2.5 py-2 text-slate-400">
                    No Production Houses available. Add one below.
                  </div>
                ) : (
                  houseStats.list.map((house) => {
                    const norm = normalizeProductionHouse(house);
                    const count = houseStats.movieCounts.get(norm) || 0;
                    const checked = assignedHouses.some(
                      (h) => normalizeProductionHouse(h) === norm,
                    );
                    return (
                      <label
                        key={house}
                        className="flex items-center gap-2 px-2.5 py-1.5 cursor-pointer hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleHouseSelection(
                              assignedHouses,
                              setAssignedHouses,
                              house,
                            )
                          }
                        />
                        <span className="truncate text-slate-800">
                          {house}{' '}
                          <span className="text-slate-400 font-mono">
                            ({count} {count === 1 ? 'movie' : 'movies'})
                          </span>
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
              <div className="mt-1.5 flex items-center gap-1.5">
                <input
                  value={customHouseInput}
                  onChange={(e) => setCustomHouseInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomHouseToSelection(
                        customHouseInput,
                        () => setCustomHouseInput(''),
                        assignedHouses,
                        setAssignedHouses,
                      );
                    }
                  }}
                  placeholder="Add new Production House..."
                  className="flex-1 h-7 px-2 rounded border border-slate-200 bg-white text-[11px]"
                />
                <button
                  type="button"
                  onClick={() =>
                    addCustomHouseToSelection(
                      customHouseInput,
                      () => setCustomHouseInput(''),
                      assignedHouses,
                      setAssignedHouses,
                    )
                  }
                  className="h-7 px-2.5 rounded border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  + Add
                </button>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Users automatically gain access to all movies under their assigned Production Houses.
              </p>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full h-9 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              {creating ? 'Writing to DynamoDB...' : 'Create User Account'}
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: Teams & Access Roles Management */}
      {activeTab === 'org' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start text-xs">
          {/* Organization Teams Panel */}
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-slate-700" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    Organization Teams ({teams.length})
                  </h2>
                </div>
              </div>

              <div className="divide-y divide-slate-200">
                {teams.map((team) => {
                  const memberCount = teamMembers.filter(
                    (m) => m.org === team.name,
                  ).length;
                  const isEditingTeam = editingTeamId === team.id;

                  return (
                    <div key={team.id} className="p-4 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 text-sm">
                            {team.name}
                          </div>
                          <div className="text-slate-500 mt-0.5">
                            {team.description || 'No description'} ·{' '}
                            <span className="font-mono">
                              {memberCount} member(s)
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingTeam) {
                                setEditingTeamId(null);
                              } else {
                                setEditingTeamId(team.id);
                                setEditTeamName(team.name);
                                setEditTeamDesc(team.description || '');
                              }
                            }}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTeam(team)}
                            aria-label={`Delete team ${team.name}`}
                            className="p-1.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isEditingTeam && (
                        <div className="p-3 rounded bg-slate-50 border border-slate-200 space-y-2.5">
                          <div>
                            <label className="block text-slate-600 mb-1">
                              Team Name *
                            </label>
                            <input
                              value={editTeamName}
                              onChange={(e) => setEditTeamName(e.target.value)}
                              className="w-full h-8 px-2.5 rounded border border-slate-200 bg-white"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-600 mb-1">
                              Description
                            </label>
                            <input
                              value={editTeamDesc}
                              onChange={(e) => setEditTeamDesc(e.target.value)}
                              className="w-full h-8 px-2.5 rounded border border-slate-200 bg-white"
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingTeamId(null)}
                              className="h-8 px-3 rounded border border-slate-200 bg-white text-slate-600"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveTeamEdit(team.id)}
                              className="h-8 px-3 rounded bg-slate-900 text-white font-medium"
                            >
                              Save Team
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={handleCreateTeam}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Plus className="w-4 h-4" />
                <span>Add Organization Team</span>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Team Name *</label>
                <input
                  required
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                  placeholder="e.g. Regional Agency"
                  className="w-full h-8 px-2.5 rounded border border-slate-200"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Description</label>
                <input
                  value={newTeamDesc}
                  onChange={(e) => setNewTeamDesc(e.target.value)}
                  placeholder="Scope & promotional unit responsibility"
                  className="w-full h-8 px-2.5 rounded border border-slate-200"
                />
              </div>
              <button
                type="submit"
                disabled={creatingTeam}
                className="h-9 px-4 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
              >
                {creatingTeam ? 'Adding...' : 'Add Team'}
              </button>
            </form>
          </div>

          {/* Access Roles Panel */}
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-slate-700" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    Access Roles & Menu Permissions ({accessRoles.length})
                  </h2>
                </div>
              </div>

              <div className="divide-y divide-slate-200">
                {accessRoles.map((role) => {
                  const userCount = teamMembers.filter(
                    (m) => m.roleType === role.name,
                  ).length;
                  const isEditingRole = editingRoleId === role.id;
                  const isCoreAdmin = role.name === 'Admin';

                  return (
                    <div key={role.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 text-sm">
                            {role.name}{' '}
                            <span className="text-xs font-normal text-slate-400 font-mono">
                              ({userCount} user{userCount === 1 ? '' : 's'})
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {APPROVAL_LIMIT_LABELS[role.approvalTierLimit]}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-1">
                            Menus:{' '}
                            {role.allowedSections
                              .map((s) => NAV_SECTION_LABELS[s] || s)
                              .join(', ')}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingRole) {
                                setEditingRoleId(null);
                              } else {
                                setEditingRoleId(role.id);
                                setEditRoleName(role.name);
                                setEditRoleSections([...role.allowedSections]);
                                setEditRoleTierLimit(role.approvalTierLimit);
                              }
                            }}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          {!isCoreAdmin && (
                            <button
                              type="button"
                              onClick={() => handleDeleteRole(role)}
                              aria-label={`Delete role ${role.name}`}
                              className="p-1.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {isEditingRole && (
                        <div className="p-3 rounded bg-slate-50 border border-slate-200 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-slate-600 mb-1">
                                Role Name *
                              </label>
                              <input
                                disabled={isCoreAdmin}
                                value={editRoleName}
                                onChange={(e) =>
                                  setEditRoleName(e.target.value)
                                }
                                className="w-full h-8 px-2.5 rounded border border-slate-200 bg-white disabled:bg-slate-100"
                              />
                            </div>
                            <div>
                              <label className="block text-slate-600 mb-1">
                                Approval Tier Authority
                              </label>
                              <select
                                disabled={isCoreAdmin}
                                value={editRoleTierLimit}
                                onChange={(e) =>
                                  setEditRoleTierLimit(
                                    Number(e.target.value) as 0 | 1 | 2 | 3,
                                  )
                                }
                                className="w-full h-8 px-2 rounded border border-slate-200 bg-white disabled:bg-slate-100"
                              >
                                <option value={0}>0 · Executor Only</option>
                                <option value={1}>1 · Tier 1 Reviewer</option>
                                <option value={2}>2 · Tier 2 Reviewer</option>
                                <option value={3}>
                                  3 · Tier 3 Executive Sign-Off
                                </option>
                              </select>
                            </div>
                          </div>

                          <div>
                            <label className="block text-slate-600 mb-1.5">
                              Allowed Navigation Menus
                            </label>
                            <div className="grid grid-cols-2 gap-1.5">
                              {ALL_NAV_SECTIONS.map((sec) => (
                                <label
                                  key={sec}
                                  className="flex items-center gap-2 px-2 py-1 rounded border border-slate-200 bg-white cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    disabled={isCoreAdmin}
                                    checked={editRoleSections.includes(sec)}
                                    onChange={() =>
                                      toggleSectionSelection(
                                        editRoleSections,
                                        setEditRoleSections,
                                        sec,
                                      )
                                    }
                                  />
                                  <span className="truncate">
                                    {NAV_SECTION_LABELS[sec]}
                                  </span>
                                </label>
                              ))}
                            </div>
                          </div>

                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingRoleId(null)}
                              className="h-8 px-3 rounded border border-slate-200 bg-white text-slate-600"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveRoleEdit(role.id)}
                              className="h-8 px-3 rounded bg-slate-900 text-white font-medium"
                            >
                              Save Role
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={handleCreateRole}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Plus className="w-4 h-4" />
                <span>Add Access Role</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">
                    Role Name *
                  </label>
                  <input
                    required
                    value={newRoleName}
                    onChange={(e) => setNewRoleName(e.target.value)}
                    placeholder="e.g. Regional Marketing Head"
                    className="w-full h-8 px-2.5 rounded border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">
                    Approval Authority
                  </label>
                  <select
                    value={newRoleTierLimit}
                    onChange={(e) =>
                      setNewRoleTierLimit(
                        Number(e.target.value) as 0 | 1 | 2 | 3,
                      )
                    }
                    className="w-full h-8 px-2 rounded border border-slate-200 bg-white"
                  >
                    <option value={0}>0 · Executor Only</option>
                    <option value={1}>1 · Tier 1 Reviewer</option>
                    <option value={2}>2 · Tier 2 Reviewer</option>
                    <option value={3}>3 · Tier 3 Executive Sign-Off</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-600 mb-1.5">
                  Allowed Navigation Menus
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {ALL_NAV_SECTIONS.map((sec) => (
                    <label
                      key={sec}
                      className="flex items-center gap-2 px-2 py-1 rounded border border-slate-200 bg-slate-50/50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={newRoleSections.includes(sec)}
                        onChange={() =>
                          toggleSectionSelection(
                            newRoleSections,
                            setNewRoleSections,
                            sec,
                          )
                        }
                      />
                      <span className="truncate">
                        {NAV_SECTION_LABELS[sec]}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={creatingRole}
                className="h-9 px-4 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
              >
                {creatingRole ? 'Adding...' : 'Add Access Role'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 3: DynamoDB Inspector */}
      {activeTab === 'dynamodb' && (
        <div className="space-y-4 text-xs">
          {/* Connection Metadata & Health Test */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Database className="w-5 h-5 text-slate-900 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Table: {dynamoInfo?.tableName || 'moviepromo'}
                  </div>
                  <div className="text-slate-500 mt-0.5 font-mono">
                    Mode: {dynamoInfo?.storageMode || '...'} · Region:{' '}
                    {dynamoInfo?.region || '...'} · Key Schema:{' '}
                    {dynamoInfo?.keySchema || '...'} · Endpoint:{' '}
                    {dynamoInfo?.endpoint || '...'}
                  </div>
                  {testResult && (
                    <div className="mt-2 text-emerald-700 font-medium">
                      {testResult}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleTestDynamoReadWrite}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded bg-slate-900 text-white font-medium hover:bg-slate-800"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Test Read / Write</span>
                </button>
                <button
                  type="button"
                  onClick={handleSeedDynamo}
                  disabled={seedingDynamo}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded border border-slate-300 bg-white text-slate-800 font-medium hover:bg-slate-50 disabled:opacity-50"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>
                    {seedingDynamo ? 'Syncing...' : 'Seed / Sync Data'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={loadDynamoInspect}
                  disabled={loadingDynamo}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {dynamoInfo?.connectionError && (
              <div className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-700">
                AWS DynamoDB connection error: {dynamoInfo.connectionError}
              </div>
            )}

            {dynamoInfo?.storageMode === 'local-dynamodb-store' && (
              <div className="p-3 rounded bg-amber-50 border border-amber-200 text-xs text-amber-800">
                Running on the local DynamoDB fallback store because AWS
                credentials are not configured in server environment secrets. Add{' '}
                <span className="font-mono font-medium">AWS_REGION</span>,{' '}
                <span className="font-mono font-medium">AWS_ACCESS_KEY_ID</span>,{' '}
                <span className="font-mono font-medium">
                  AWS_SECRET_ACCESS_KEY
                </span>
                , and{' '}
                <span className="font-mono font-medium">
                  DYNAMODB_TABLE_NAME=moviepromo
                </span>{' '}
                in Settings -&gt; Secrets to write directly to your live AWS
                DynamoDB table.
              </div>
            )}
          </div>

          {/* Entity Counts */}
          {dynamoInfo && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setEntityFilter('ALL')}
                className={`px-3 py-1.5 rounded border font-medium ${
                  entityFilter === 'ALL'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                All Items ({dynamoInfo.totalItems})
              </button>
              {Object.entries(dynamoInfo.countsByEntity).map(([et, count]) => (
                <button
                  key={et}
                  type="button"
                  onClick={() => setEntityFilter(et)}
                  className={`px-3 py-1.5 rounded border font-mono ${
                    entityFilter === et
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {et} ({count})
                </button>
              ))}
            </div>
          )}

          {/* Records Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">Partition Key (PK)</th>
                    <th className="py-2.5 px-4">Sort Key (SK)</th>
                    <th className="py-2.5 px-4">Entity Type</th>
                    <th className="py-2.5 px-4">Record Summary</th>
                    <th className="py-2.5 px-4">Updated At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {loadingDynamo ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-10 text-center text-slate-500"
                      >
                        Scanning DynamoDB table...
                      </td>
                    </tr>
                  ) : visibleRecords.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-10 text-center text-slate-500"
                      >
                        No DynamoDB records found.
                      </td>
                    </tr>
                  ) : (
                    visibleRecords.map((rec) => (
                      <tr
                        key={`${rec.PK}::${rec.SK}`}
                        className="hover:bg-slate-50"
                      >
                        <td className="py-2 px-4 font-mono text-slate-800 whitespace-nowrap">
                          {rec.PK}
                        </td>
                        <td className="py-2 px-4 font-mono text-slate-600 whitespace-nowrap">
                          {rec.SK}
                        </td>
                        <td className="py-2 px-4 font-mono text-slate-700 whitespace-nowrap">
                          {rec.entityType}
                        </td>
                        <td className="py-2 px-4 text-slate-700">
                          {rec.summary}
                        </td>
                        <td className="py-2 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {rec.updatedAt.slice(0, 19).replace('T', ' ')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
