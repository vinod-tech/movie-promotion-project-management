export type CampaignPhase =
  | 'Pre-Release & Teaser'
  | 'Trailer & Key Art'
  | 'Press & Junket'
  | 'Digital & Social'
  | 'Premiere & Theatrical'
  | 'Post-Release & Awards';

export const CAMPAIGN_PHASES: CampaignPhase[] = [
  'Pre-Release & Teaser',
  'Trailer & Key Art',
  'Press & Junket',
  'Digital & Social',
  'Premiere & Theatrical',
  'Post-Release & Awards',
];

export type OrganizationTeam = string;

export const DEFAULT_TEAMS: string[] = ['iHorse', 'Production'];

export type TaskPriority = 'Critical' | 'High' | 'Standard';

export type ApprovalTierLevel = 0 | 1 | 2 | 3;

export type MemberRoleType = string;

export const ALL_MEMBER_ROLES: string[] = [
  'Admin',
  'Executive Approver',
  'Creative Director',
  'Team Lead',
  'Executor',
];

export type NavSection =
  | 'reporting'
  | 'library'
  | 'onboarding'
  | 'configuration'
  | 'execution'
  | 'approvals'
  | 'admin';

export const ALL_NAV_SECTIONS: NavSection[] = [
  'reporting',
  'library',
  'onboarding',
  'configuration',
  'execution',
  'approvals',
  'admin',
];

export const NAV_SECTION_LABELS: Record<NavSection, string> = {
  reporting: 'Completion & Reports',
  library: 'Master Task Library',
  onboarding: 'Movie Onboarding',
  configuration: 'Project Configuration',
  execution: 'Task Execution',
  approvals: 'Approval Queue',
  admin: 'Admin & DynamoDB',
};

export const ROLE_ALLOWED_SECTIONS: Record<string, NavSection[]> = {
  Admin: [
    'reporting',
    'library',
    'onboarding',
    'configuration',
    'execution',
    'approvals',
    'admin',
  ],
  'Creative Director': [
    'reporting',
    'library',
    'onboarding',
    'configuration',
    'approvals',
  ],
  'Team Lead': [
    'reporting',
    'library',
    'configuration',
    'execution',
    'approvals',
  ],
  'Executive Approver': ['reporting', 'approvals'],
  Executor: ['execution', 'reporting'],
};

export interface TeamConfig {
  id: string;
  name: string;
  description?: string;
  isSystem?: boolean;
  updatedAt: string;
}

export interface AccessRoleConfig {
  id: string;
  name: string;
  allowedSections: NavSection[];
  approvalTierLimit: 0 | 1 | 2 | 3;
  isSystem?: boolean;
  updatedAt: string;
}

export function getAllowedSectionsForRole(
  role: MemberRoleType,
  accessRoles?: AccessRoleConfig[],
): NavSection[] {
  if (role === 'Admin') {
    return ALL_NAV_SECTIONS;
  }
  if (accessRoles && accessRoles.length > 0) {
    const matched = accessRoles.find((r) => r.name === role);
    if (matched) {
      return matched.allowedSections;
    }
  }
  return ROLE_ALLOWED_SECTIONS[role] ?? ['reporting', 'execution'];
}

export function canAccessSection(
  role: MemberRoleType,
  section: NavSection,
  accessRoles?: AccessRoleConfig[],
): boolean {
  return getAllowedSectionsForRole(role, accessRoles).includes(section);
}

export type WorkflowStatus =
  | 'Not Started'
  | 'In Execution'
  | 'Pending L1 Review'
  | 'Pending L2 Review'
  | 'Pending L3 Sign-Off'
  | 'Revision Requested'
  | 'Approved'
  | 'Completed';

export function formatWorkflowStatusLabel(task: {
  status: WorkflowStatus;
  currentTier?: number;
  approvalChain?: ApprovalStepConfig[];
}): string {
  if (!task.status.startsWith('Pending')) {
    return task.status;
  }
  const step = task.approvalChain?.find((s) => s.tier === task.currentTier);
  const reviewerName = step?.approverName?.trim();
  if (reviewerName && reviewerName !== 'Unassigned') {
    return `Pending (${reviewerName}) Review`;
  }
  return 'Pending (Unassigned) Review';
}


export interface ApprovalStepConfig {
  tier: ApprovalTierLevel;
  roleLabel: string;
  org: OrganizationTeam;
  approverId: string;
  approverName: string;
}

export interface ChecklistSubItem {
  id: string;
  label: string;
  required: boolean;
  completed?: boolean;
  completedBy?: string;
  completedAt?: string;
}

export interface MasterTask {
  id: string;
  code: string;
  title: string;
  phase: CampaignPhase;
  description: string;
  defaultTeam: OrganizationTeam;
  defaultOffsetDays: number;
  priority: TaskPriority;
  approvalTiers: ApprovalTierLevel;
  defaultApprovers: ApprovalStepConfig[];
  checklist: ChecklistSubItem[];
  active: boolean;
  updatedAt: string;
}

export interface ApprovalAuditEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action:
    | 'Created'
    | 'Started'
    | 'Submitted'
    | 'Completed'
    | 'Approved Tier'
    | 'Final Approved'
    | 'Revision Requested'
    | 'Reassigned'
    | 'Updated Checklist'
    | 'Attached File'
    | 'Attached Voice Note';
  note?: string;
  tier?: number;
}

export interface TaskAttachment {
  id: string;
  kind: 'file' | 'voice_note';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  s3Key: string;
  url?: string;
  durationSec?: number;
  uploadedById: string;
  uploadedByName: string;
  uploadedAt: string;
}

export interface ProjectTask {
  id: string;
  projectId: string;
  masterTaskId?: string;
  code: string;
  title: string;
  phase: CampaignPhase;
  description: string;
  team: OrganizationTeam;
  assigneeId: string;
  assigneeName: string;
  dueDate: string;
  priority: TaskPriority;
  status: WorkflowStatus;
  currentTier: number;
  maxTiers: ApprovalTierLevel;
  approvalChain: ApprovalStepConfig[];
  checklist: ChecklistSubItem[];
  executionNotes: string;
  deliverableUrl: string;
  attachments?: TaskAttachment[];
  auditLog: ApprovalAuditEntry[];
  updatedAt: string;
}

export interface TeamMember {
  id: string;
  name: string;
  title: string;
  org: OrganizationTeam;
  roleType: MemberRoleType;
  email: string;
  avatarUrl?: string;
  assignedProductionHouses?: string[];
  assignedMovieIds?: string[];
  hasPassword?: boolean;
}

export type ProjectStatus =
  | 'Onboarding'
  | 'Active Campaign'
  | 'Release Week'
  | 'Completed';

export type BudgetTier = 'Tentpole' | 'Mid-Budget' | 'Prestige Indie';

export interface MovieProject {
  id: string;
  code: string;
  title: string;
  director: string;
  productionHouse: string;
  genre: string;
  releaseDate: string;
  territory: string;
  budgetTier: BudgetTier;
  status: ProjectStatus;
  posterUrl: string;
  posterS3Key?: string;
  synopsis: string;
  approvalHierarchy: ApprovalStepConfig[];
  teamMemberIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface BootstrapPayload {
  storageMode: 'aws-dynamodb' | 'local-dynamodb-store';
  tableName: string;
  s3Bucket?: string;
  s3Mode?: 'aws-s3' | 'local-s3-store';
  currentUser: TeamMember;
  teamMembers: TeamMember[];
  teams: TeamConfig[];
  accessRoles: AccessRoleConfig[];
  masterTasks: MasterTask[];
  productionHouses: string[];
  projects: MovieProject[];
  projectTasks: ProjectTask[];
}

export function normalizeProductionHouse(name: string | undefined): string {
  return (name || '').trim().toLowerCase();
}

export function getMemberProductionHouses(
  member: Pick<
    TeamMember,
    'assignedProductionHouses' | 'assignedMovieIds' | 'id'
  >,
  allProjects: MovieProject[],
): string[] {
  if (Array.isArray(member.assignedProductionHouses)) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of member.assignedProductionHouses) {
      const trimmed = (raw || '').trim();
      const norm = trimmed.toLowerCase();
      if (trimmed && !seen.has(norm)) {
        seen.add(norm);
        out.push(trimmed);
      }
    }
    return out;
  }
  const legacyMovieIds = Array.isArray(member.assignedMovieIds)
    ? member.assignedMovieIds
    : allProjects
        .filter((p) => p.teamMemberIds.includes(member.id))
        .map((p) => p.id);
  const seen = new Set<string>();
  const houses: string[] = [];
  for (const proj of allProjects) {
    if (!legacyMovieIds.includes(proj.id)) continue;
    const trimmed = (proj.productionHouse || '').trim();
    const norm = trimmed.toLowerCase();
    if (trimmed && !seen.has(norm)) {
      seen.add(norm);
      houses.push(trimmed);
    }
  }
  return houses;
}

export function memberHasProductionHouse(
  member: Pick<
    TeamMember,
    'assignedProductionHouses' | 'assignedMovieIds' | 'id'
  >,
  productionHouse: string | undefined,
  allProjects: MovieProject[] = [],
): boolean {
  const target = normalizeProductionHouse(productionHouse);
  if (!target) return false;
  return getMemberProductionHouses(member, allProjects).some(
    (h) => normalizeProductionHouse(h) === target,
  );
}

export function canUserAccessProject(
  user: Pick<
    TeamMember,
    'roleType' | 'assignedProductionHouses' | 'assignedMovieIds' | 'id'
  >,
  project: MovieProject,
  allProjects: MovieProject[] = [project],
): boolean {
  if (user.roleType === 'Admin') return true;
  return memberHasProductionHouse(user, project.productionHouse, allProjects);
}

export interface AuthStatusPayload {
  adminClaimed: boolean;
  storageMode: 'aws-dynamodb' | 'local-dynamodb-store';
  tableName: string;
}

export interface AuthSessionPayload {
  token: string;
  user: TeamMember;
}

export interface DynamoInspectRecord {
  PK: string;
  SK: string;
  entityType: string;
  updatedAt: string;
  summary: string;
}

export interface DynamoInspectPayload {
  storageMode: 'aws-dynamodb' | 'local-dynamodb-store';
  tableName: string;
  region: string;
  endpoint: string;
  keySchema: string;
  connectionError?: string;
  totalItems: number;
  countsByEntity: Record<string, number>;
  records: DynamoInspectRecord[];
}

export function isValidHttpUrl(value: string): boolean {
  if (!value.trim()) return true;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidPosterRef(value: string): boolean {
  const v = value.trim();
  if (!v) return true;
  if (v.startsWith('/src/assets/images/')) return true;
  if (
    /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(v) &&
    v.length <= 260_000
  ) {
    return true;
  }
  return isValidHttpUrl(v);
}

export function addDaysToIsoDate(isoDate: string, offsetDays: number): string {
  const base = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    return isoDate;
  }
  base.setUTCDate(base.getUTCDate() + offsetDays);
  return base.toISOString().slice(0, 10);
}
