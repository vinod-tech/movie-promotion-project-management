import {
  AccessRoleConfig,
  AuthSessionPayload,
  AuthStatusPayload,
  BootstrapPayload,
  DynamoInspectPayload,
  MasterTask,
  MemberRoleType,
  MovieProject,
  NavSection,
  OrganizationTeam,
  ProjectTask,
  TeamConfig,
  TeamMember,
} from '../../shared/types';

// Stored strictly in JS memory per session (never persisted in localStorage/sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

async function uploadBinaryRequest<T>(
  url: string,
  body: Blob,
  extraHeaders: Record<string, string>,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    ...extraHeaders,
  };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Upload failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  authStatus: () => request<AuthStatusPayload>('/api/auth/status'),

  claimAdmin: (payload: {name: string; email: string; password: string}) =>
    request<AuthSessionPayload>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: {email: string; password: string}) =>
    request<AuthSessionPayload>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  bootstrap: () => request<BootstrapPayload>('/api/bootstrap'),

  // Admin: User & Role Management
  createAdminUser: (payload: {
    name: string;
    title: string;
    email: string;
    org: OrganizationTeam;
    roleType: MemberRoleType;
    assignedProductionHouses?: string[];
    password?: string;
  }) =>
    request<TeamMember>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAdminUser: (
    id: string,
    payload: Partial<{
      name: string;
      title: string;
      email: string;
      org: OrganizationTeam;
      roleType: MemberRoleType;
      assignedProductionHouses: string[];
      password: string;
    }>,
  ) =>
    request<TeamMember>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteAdminUser: (id: string) =>
    request<{deleted: boolean; id: string}>(
      `/api/admin/users/${encodeURIComponent(id)}`,
      {method: 'DELETE'},
    ),

  // Admin: Teams Management
  createAdminTeam: (payload: {name: string; description?: string}) =>
    request<TeamConfig>('/api/admin/teams', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAdminTeam: (
    id: string,
    payload: {name: string; description?: string},
  ) =>
    request<TeamConfig>(`/api/admin/teams/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteAdminTeam: (id: string) =>
    request<{deleted: boolean; id: string}>(
      `/api/admin/teams/${encodeURIComponent(id)}`,
      {method: 'DELETE'},
    ),

  // Admin: Access Roles Management
  createAdminRole: (payload: {
    name: string;
    allowedSections: NavSection[];
    approvalTierLimit: 0 | 1 | 2 | 3;
  }) =>
    request<AccessRoleConfig>('/api/admin/roles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateAdminRole: (
    id: string,
    payload: {
      name: string;
      allowedSections: NavSection[];
      approvalTierLimit: 0 | 1 | 2 | 3;
    },
  ) =>
    request<AccessRoleConfig>(`/api/admin/roles/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteAdminRole: (id: string) =>
    request<{deleted: boolean; id: string}>(
      `/api/admin/roles/${encodeURIComponent(id)}`,
      {method: 'DELETE'},
    ),

  // Admin: DynamoDB Table Inspection & Verification
  inspectDynamoDB: () =>
    request<DynamoInspectPayload>('/api/admin/dynamodb-inspect'),

  testDynamoDB: () =>
    request<{
      ok: boolean;
      latencyMs: number;
      tableName: string;
      storageMode: string;
      verifiedAt: string;
    }>('/api/admin/dynamodb-test', {method: 'POST'}),

  seedDynamoDB: () =>
    request<{
      ok: boolean;
      totalItems: number;
      tableName: string;
      storageMode: string;
    }>('/api/admin/dynamodb-seed', {method: 'POST'}),

  createTeamMember: (
    payload: Omit<TeamMember, 'id'> & {password?: string},
    _actorId?: string,
  ) =>
    request<TeamMember>('/api/team-members', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  toggleProductionHouseMember: (
    projectId: string,
    payload: {memberId: string; assigned: boolean},
  ) =>
    request<{member: TeamMember; productionHouse: string; assigned: boolean}>(
      `/api/projects/${encodeURIComponent(projectId)}/production-house-members`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  createMasterTask: (
    payload: Omit<MasterTask, 'id' | 'updatedAt' | 'active'>,
    _actorId?: string,
  ) =>
    request<MasterTask>('/api/master-tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMasterTask: (
    id: string,
    payload: Partial<MasterTask>,
    _actorId?: string,
  ) =>
    request<MasterTask>(`/api/master-tasks/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteMasterTask: (id: string, _actorId?: string) =>
    request<{deleted: boolean; id: string}>(
      `/api/master-tasks/${encodeURIComponent(id)}`,
      {method: 'DELETE'},
    ),

  createProject: (
    payload: {
      title: string;
      code?: string;
      director: string;
      productionHouse: string;
      genre: string;
      releaseDate: string;
      territory: string;
      budgetTier: MovieProject['budgetTier'];
      posterUrl: string;
      posterS3Key?: string;
      synopsis: string;
      selectedMasterTaskIds: string[];
      approvalHierarchy: MovieProject['approvalHierarchy'];
      teamMemberIds: string[];
    },
    _actorId?: string,
  ) =>
    request<{project: MovieProject; tasks: ProjectTask[]}>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadPoster: (file: File, projectId?: string) =>
    uploadBinaryRequest<{
      s3Key: string;
      url: string;
      bucket: string;
      mode: 'aws-s3' | 'local-s3-store';
      mimeType: string;
      sizeBytes: number;
    }>('/api/uploads/poster', file, {
      'x-content-type': file.type || 'image/jpeg',
      'x-file-name': file.name.replace(/[^\x20-\x7E]/g, '_').slice(0, 120),
      ...(projectId ? {'x-project-id': projectId} : {}),
    }),

  updateProject: (
    id: string,
    payload: Partial<MovieProject>,
    _actorId?: string,
  ) =>
    request<MovieProject>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteProject: (id: string) =>
    request<{deleted: boolean; id: string}>(
      `/api/projects/${encodeURIComponent(id)}`,
      {method: 'DELETE'},
    ),

  applyProjectHierarchy: (projectId: string, _actorId?: string) =>
    request<ProjectTask[]>(
      `/api/projects/${encodeURIComponent(projectId)}/apply-hierarchy`,
      {method: 'POST'},
    ),

  createProjectTask: (
    projectId: string,
    payload: {
      title: string;
      code: string;
      phase: ProjectTask['phase'];
      description: string;
      team: ProjectTask['team'];
      assigneeId: string;
      assigneeName: string;
      dueDate: string;
      priority: ProjectTask['priority'];
      maxTiers: ProjectTask['maxTiers'];
      checklist: ProjectTask['checklist'];
    },
    _actorId?: string,
  ) =>
    request<ProjectTask>(
      `/api/projects/${encodeURIComponent(projectId)}/tasks`,
      {method: 'POST', body: JSON.stringify(payload)},
    ),

  updateProjectTask: (
    projectId: string,
    taskId: string,
    payload: Partial<ProjectTask>,
    _actorId?: string,
  ) =>
    request<ProjectTask>(
      `/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
      {method: 'PUT', body: JSON.stringify(payload)},
    ),

  deleteProjectTask: (projectId: string, taskId: string, _actorId?: string) =>
    request<{deleted: boolean; id: string}>(
      `/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
      {method: 'DELETE'},
    ),

  transitionTask: (
    projectId: string,
    taskId: string,
    action: 'start' | 'submit' | 'complete' | 'approve' | 'request_revision',
    note: string,
    _actorId?: string,
  ) =>
    request<ProjectTask>(
      `/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/transition`,
      {method: 'POST', body: JSON.stringify({action, note})},
    ),

  uploadTaskAttachment: (
    projectId: string,
    taskId: string,
    file: Blob,
    meta: {
      kind: 'file' | 'voice_note';
      fileName: string;
      mimeType: string;
      durationSec?: number;
    },
  ) =>
    uploadBinaryRequest<ProjectTask>(
      `/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/attachments`,
      file,
      {
        'x-attachment-kind': meta.kind,
        'x-content-type': meta.mimeType,
        'x-file-name': meta.fileName.replace(/[^\x20-\x7E]/g, '_').slice(0, 120),
        ...(meta.durationSec !== undefined
          ? {'x-duration-sec': String(meta.durationSec)}
          : {}),
      },
    ),

  deleteTaskAttachment: (
    projectId: string,
    taskId: string,
    attachmentId: string,
  ) =>
    request<ProjectTask>(
      `/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachmentId)}`,
      {method: 'DELETE'},
    ),
};
