import crypto from 'crypto';
import dotenv from 'dotenv';
import express, {NextFunction, Request, Response} from 'express';
import fs from 'fs';
import path from 'path';
import {
  AccessRoleConfig,
  addDaysToIsoDate,
  ALL_NAV_SECTIONS,
  ApprovalAuditEntry,
  ApprovalStepConfig,
  ApprovalTierLevel,
  BudgetTier,
  CAMPAIGN_PHASES,
  CampaignPhase,
  canAccessSection,
  canUserAccessProject,
  ChecklistSubItem,
  DynamoInspectRecord,
  getMemberProductionHouses,
  isValidHttpUrl,
  isValidPosterRef,
  MasterTask,
  memberHasProductionHouse,
  MemberRoleType,
  MovieProject,
  NavSection,
  normalizeProductionHouse,
  OrganizationTeam,
  ProjectStatus,
  ProjectTask,
  TaskAttachment,
  TaskPriority,
  TeamConfig,
  TeamMember,
  WorkflowStatus,
} from './shared/types.ts';
import {db} from './server/dynamodb.ts';
import {
  isValidS3Key,
  s3Storage,
  sanitizeUploadFileName,
} from './server/s3.ts';
import {ensureSeeded, SEED_ACCESS_ROLES, SEED_TEAMS} from './server/seed.ts';

dotenv.config();

const PORT = Number(process.env.PORT || process.env.APP_PORT || 3000);
const isProduction =
  process.env.NODE_ENV === 'production' ||
  process.env.AMPLIFY_COMPUTE === 'true';

// Ephemeral in-memory fallback if SESSION_SECRET env var is not configured
const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

interface AuthCredentialRecord {
  userId: string;
  email: string;
  salt: string;
  passwordHash: string;
  updatedAt: string;
}

interface AuthenticatedRequest extends Request {
  authUser?: TeamMember;
}

function sanitizeString(val: unknown, maxLen = 400): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

async function getTeamConfigs(): Promise<TeamConfig[]> {
  const recs = await db.scanByEntityType<TeamConfig>('TEAM_CONFIG');
  if (recs.length === 0) return SEED_TEAMS;
  return recs.map((r) => r.data).sort((a, b) => a.name.localeCompare(b.name));
}

async function getAccessRoleConfigs(): Promise<AccessRoleConfig[]> {
  const recs = await db.scanByEntityType<AccessRoleConfig>('ROLE_CONFIG');
  if (recs.length === 0) return SEED_ACCESS_ROLES;
  return recs.map((r) => r.data).sort((a, b) => {
    if (a.name === 'Admin') return -1;
    if (b.name === 'Admin') return 1;
    return b.approvalTierLimit - a.approvalTierLimit || a.name.localeCompare(b.name);
  });
}

function isValidTeam(val: unknown, teams: TeamConfig[]): val is OrganizationTeam {
  return typeof val === 'string' && teams.some((t) => t.name === val);
}

function isValidPhase(val: unknown): val is CampaignPhase {
  return typeof val === 'string' && (CAMPAIGN_PHASES as string[]).includes(val);
}

function isValidPriority(val: unknown): val is TaskPriority {
  return val === 'Critical' || val === 'High' || val === 'Standard';
}

function isValidTier(val: unknown): val is ApprovalTierLevel {
  return val === 0 || val === 1 || val === 2 || val === 3;
}

function isValidRole(val: unknown, roles: AccessRoleConfig[]): val is MemberRoleType {
  return typeof val === 'string' && roles.some((r) => r.name === val);
}

function isValidBudgetTier(val: unknown): val is BudgetTier {
  return (
    val === 'Tentpole' || val === 'Mid-Budget' || val === 'Prestige Indie'
  );
}

function isValidProjectStatus(val: unknown): val is ProjectStatus {
  return (
    val === 'Onboarding' ||
    val === 'Active Campaign' ||
    val === 'Release Week' ||
    val === 'Completed'
  );
}

function statusForTier(tier: number): WorkflowStatus {
  if (tier === 1) return 'Pending L1 Review';
  if (tier === 2) return 'Pending L2 Review';
  return 'Pending L3 Sign-Off';
}

async function hydrateProject(project: MovieProject): Promise<MovieProject> {
  if (!project.posterS3Key || !isValidS3Key(project.posterS3Key)) {
    return project;
  }
  const signed = await s3Storage.getSignedReadUrl(
    project.posterS3Key,
    SESSION_SIGNING_KEY,
  );
  return {
    ...project,
    posterUrl: signed || project.posterUrl,
  };
}

async function hydrateTask(task: ProjectTask): Promise<ProjectTask> {
  if (!task.attachments || task.attachments.length === 0) {
    return task;
  }
  const attachments = await Promise.all(
    task.attachments.map(async (att) => {
      if (!att.s3Key || !isValidS3Key(att.s3Key)) return att;
      const signed = await s3Storage.getSignedReadUrl(
        att.s3Key,
        SESSION_SIGNING_KEY,
      );
      return {
        ...att,
        url: signed || att.url,
      };
    }),
  );
  return {
    ...task,
    attachments,
  };
}

function hashPassword(password: string): {salt: string; passwordHash: string} {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return {salt, passwordHash: hash};
}

function verifyPassword(
  password: string,
  salt: string,
  expectedHashHex: string,
): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function safeEqualStrings(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function signSessionToken(user: TeamMember): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      role: user.roleType,
      exp: Date.now() + TOKEN_TTL_MS,
    }),
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(
  token: string,
): {sub: string; role: MemberRoleType; exp: number} | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest('base64url');
  if (!safeEqualStrings(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf-8'),
    );
    if (!parsed?.sub || !parsed?.exp || Date.now() > Number(parsed.exp)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function isAdminClaimed(): Promise<boolean> {
  if (process.env.ADMIN_PASSCODE?.trim()) return true;
  const [memberRecs, credRecs] = await Promise.all([
    db.scanByEntityType<TeamMember>('TEAM_MEMBER'),
    db.scanByEntityType<AuthCredentialRecord>('AUTH_CREDENTIAL'),
  ]);
  const adminIds = new Set(
    memberRecs
      .filter((r) => r.data.roleType === 'Admin')
      .map((r) => r.data.id),
  );
  return credRecs.some((c) => adminIds.has(c.data.userId));
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.header('authorization') || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
    if (!token) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const claims = verifySessionToken(token);
    if (!claims) {
      res.status(401).json({error: 'Session expired or invalid token.'});
      return;
    }
    const rec = await db.get<TeamMember>(`USER#${claims.sub}`, 'META');
    if (!rec) {
      res.status(401).json({error: 'User account no longer exists.'});
      return;
    }
    req.authUser = rec.data;
    next();
  } catch (err) {
    next(err);
  }
}

function requireRoles(...allowed: MemberRoleType[]) {
  return (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    if (user.roleType === 'Admin' || allowed.includes(user.roleType)) {
      next();
      return;
    }
    res.status(403).json({
      error: `Role "${user.roleType}" does not have permission for this operation.`,
    });
  };
}

function requireSectionPermission(section: NavSection) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const user = req.authUser;
      if (!user) {
        res.status(401).json({error: 'Authentication required.'});
        return;
      }
      if (user.roleType === 'Admin') {
        next();
        return;
      }
      const roles = await getAccessRoleConfigs();
      if (canAccessSection(user.roleType, section, roles)) {
        next();
        return;
      }
      res.status(403).json({
        error: `Role "${user.roleType}" does not have access to "${section}".`,
      });
    } catch (err) {
      next(err);
    }
  };
}

function requireAnySectionPermission(...sections: NavSection[]) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const user = req.authUser;
      if (!user) {
        res.status(401).json({error: 'Authentication required.'});
        return;
      }
      if (user.roleType === 'Admin') {
        next();
        return;
      }
      const roles = await getAccessRoleConfigs();
      if (sections.some((sec) => canAccessSection(user.roleType, sec, roles))) {
        next();
        return;
      }
      res.status(403).json({
        error: `Role "${user.roleType}" does not have permission for this operation.`,
      });
    } catch (err) {
      next(err);
    }
  };
}

function canApproveTier(
  actor: TeamMember,
  task: ProjectTask,
  tier: number,
  roles: AccessRoleConfig[],
): boolean {
  if (actor.roleType === 'Admin') return true;
  const step = task.approvalChain.find((s) => s.tier === tier);
  if (step && step.approverId && step.approverId === actor.id) return true;
  const roleCfg = roles.find((r) => r.name === actor.roleType);
  if (roleCfg) {
    return roleCfg.approvalTierLimit >= tier;
  }
  if (actor.roleType === 'Executive Approver') return true;
  if (actor.roleType === 'Creative Director' && tier <= 2) return true;
  if (actor.roleType === 'Team Lead' && tier === 1) return true;
  return false;
}

function sanitizeProductionHouses(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw.slice(0, 100)) {
    const trimmed = sanitizeString(item, 160);
    const norm = normalizeProductionHouse(trimmed);
    if (trimmed && !seen.has(norm)) {
      seen.add(norm);
      out.push(trimmed);
    }
  }
  return out;
}

function collectAllProductionHouses(
  projects: MovieProject[],
  members: TeamMember[],
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (name: string | undefined) => {
    const trimmed = (name || '').trim();
    const norm = normalizeProductionHouse(trimmed);
    if (trimmed && !seen.has(norm)) {
      seen.add(norm);
      out.push(trimmed);
    }
  };
  for (const p of projects) {
    add(p.productionHouse);
  }
  for (const m of members) {
    for (const house of getMemberProductionHouses(m, projects)) {
      add(house);
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function deriveAssignedMovieIdsForMember(
  member: TeamMember,
  allProjects: MovieProject[],
): string[] {
  if (member.roleType === 'Admin') {
    return allProjects.map((p) => p.id);
  }
  return allProjects
    .filter((p) => memberHasProductionHouse(member, p.productionHouse, allProjects))
    .map((p) => p.id);
}

async function userCanAccessProject(
  user: TeamMember,
  project: MovieProject,
  preloadedProjects?: MovieProject[],
): Promise<boolean> {
  if (user.roleType === 'Admin') return true;
  if (Array.isArray(user.assignedProductionHouses)) {
    return canUserAccessProject(user, project, [project]);
  }
  const allProjects =
    preloadedProjects ||
    (await db.scanByEntityType<MovieProject>('PROJECT')).map((r) => r.data);
  return canUserAccessProject(user, project, allProjects);
}

async function startServer() {
  try {
    await db.init();
    await ensureSeeded();
  } catch (err) {
    console.error('Initial DynamoDB setup warning:', (err as Error).message);
  }

  const app = express();
  app.use(express.json({limit: '1mb'}));

  const rawPosterUploadParser = express.raw({
    type: 'application/octet-stream',
    limit: '11mb',
  });
  const rawAttachmentUploadParser = express.raw({
    type: 'application/octet-stream',
    limit: '16mb',
  });

  // Public Health Endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    const s3Info = s3Storage.getInfo();
    res.json({
      ok: true,
      ...db.getStorageInfo(),
      s3Bucket: s3Info.bucketName,
      s3Mode: s3Info.mode,
      s3Region: s3Info.region,
    });
  });

  // Signed Local S3 Fallback Reader (only used when running without AWS credentials)
  app.get('/api/s3/local', (req: Request, res: Response) => {
    const key = sanitizeString(req.query?.key, 300);
    const exp = Number(req.query?.exp || 0);
    const sig = sanitizeString(req.query?.sig, 200);
    if (!key || !exp || !sig || Date.now() > exp || !isValidS3Key(key)) {
      res.status(403).json({error: 'Invalid or expired media URL.'});
      return;
    }
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SIGNING_KEY)
      .update(`${key}:${exp}`)
      .digest('base64url');
    if (!safeEqualStrings(sig, expectedSig)) {
      res.status(403).json({error: 'Invalid media signature.'});
      return;
    }
    const obj = s3Storage.readLocalObject(key);
    if (!obj) {
      res.status(404).json({error: 'Object not found.'});
      return;
    }
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(obj.buffer);
  });

  // S3 Upload: Key Art / Movie Poster (Bucket: movie-promotion)
  app.post(
    '/api/uploads/poster',
    requireAuth,
    requireAnySectionPermission('onboarding', 'configuration'),
    rawPosterUploadParser,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const contentTypeHeader = sanitizeString(
          req.header('x-content-type'),
          120,
        );
        const fileNameHeader = sanitizeUploadFileName(
          sanitizeString(req.header('x-file-name'), 120),
          'poster',
        );
        const projectScopeRaw = sanitizeString(req.header('x-project-id'), 64);
        const projectScope =
          projectScopeRaw.replace(/[^A-Za-z0-9_-]/g, '') || 'onboarding';

        let validated: {mimeType: string; ext: string};
        try {
          validated = s3Storage.validatePosterUpload(buffer, contentTypeHeader);
        } catch (valErr) {
          res.status(400).json({error: (valErr as Error).message});
          return;
        }

        const baseName = sanitizeUploadFileName(
          fileNameHeader.replace(/\.[^.]+$/, ''),
          'poster',
        );
        const s3Key = `posters/${projectScope}/${crypto.randomUUID().slice(0, 12)}-${baseName}.${validated.ext}`;

        let uploaded: {
          key: string;
          bucket: string;
          mode: 'aws-s3' | 'local-s3-store';
        };
        try {
          uploaded = await s3Storage.uploadObject({
            key: s3Key,
            body: buffer,
            contentType: validated.mimeType,
            originalFileName: fileNameHeader,
          });
        } catch (s3Err) {
          res.status(502).json({
            error: `S3 upload failed (${s3Storage.getInfo().bucketName}): ${(s3Err as Error).message}`,
          });
          return;
        }

        const url = await s3Storage.getSignedReadUrl(
          s3Key,
          SESSION_SIGNING_KEY,
        );
        res.status(201).json({
          s3Key: uploaded.key,
          url,
          bucket: uploaded.bucket,
          mode: uploaded.mode,
          mimeType: validated.mimeType,
          sizeBytes: buffer.length,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Public Auth Status Endpoint (exposes only whether Admin setup is claimed)
  app.get(
    '/api/auth/status',
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const claimed = await isAdminClaimed();
        const info = db.getStorageInfo();
        res.json({
          adminClaimed: claimed,
          storageMode: info.mode,
          tableName: info.tableName,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // First-Run One-Time Admin Setup / Claim Route (locks automatically once claimed)
  app.post(
    '/api/auth/claim-admin',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const claimed = await isAdminClaimed();
        if (claimed) {
          res.status(409).json({
            error: 'System administrator account has already been claimed.',
          });
          return;
        }

        const name = sanitizeString(req.body?.name, 120) || 'System Administrator';
        const email = sanitizeString(req.body?.email, 160).toLowerCase();
        const password = typeof req.body?.password === 'string' ? req.body.password : '';

        if (!email || !email.includes('@')) {
          res.status(400).json({error: 'Valid administrator email is required.'});
          return;
        }
        if (password.length < 8) {
          res
            .status(400)
            .json({error: 'Administrator password must be at least 8 characters.'});
          return;
        }

        const memberRecs = await db.scanByEntityType<TeamMember>('TEAM_MEMBER');
        const existingAdmin = memberRecs.find((r) => r.data.roleType === 'Admin')?.data;

        const now = new Date().toISOString();
        const adminUser: TeamMember = {
          id: existingAdmin?.id || 'mem-ih-admin',
          name,
          title: existingAdmin?.title || 'Head of Promotion Operations (Admin)',
          org: 'iHorse',
          roleType: 'Admin',
          email,
        };

        const {salt, passwordHash} = hashPassword(password);
        const cred: AuthCredentialRecord = {
          userId: adminUser.id,
          email,
          salt,
          passwordHash,
          updatedAt: now,
        };

        await Promise.all([
          db.put({
            PK: `USER#${adminUser.id}`,
            SK: 'META',
            entityType: 'TEAM_MEMBER',
            data: adminUser,
            updatedAt: now,
          }),
          db.put({
            PK: `AUTH#${adminUser.id}`,
            SK: 'CREDENTIAL',
            entityType: 'AUTH_CREDENTIAL',
            data: cred,
            updatedAt: now,
          }),
        ]);

        const token = signSessionToken(adminUser);
        res.status(201).json({
          token,
          user: {...adminUser, hasPassword: true},
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Role-Based Login Route
  app.post(
    '/api/auth/login',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const email = sanitizeString(req.body?.email, 160).toLowerCase();
        const password = typeof req.body?.password === 'string' ? req.body.password : '';

        if (!email || !password) {
          res.status(400).json({error: 'Email and password are required.'});
          return;
        }

        const memberRecs = await db.scanByEntityType<TeamMember>('TEAM_MEMBER');
        const user = memberRecs
          .map((r) => r.data)
          .find((m) => m.email.toLowerCase() === email);

        if (!user) {
          res.status(401).json({error: 'Invalid email or password.'});
          return;
        }

        // Check ADMIN_PASSCODE env override for Admin role
        const envAdminPass = process.env.ADMIN_PASSCODE?.trim();
        if (
          user.roleType === 'Admin' &&
          envAdminPass &&
          safeEqualStrings(password, envAdminPass)
        ) {
          const token = signSessionToken(user);
          res.json({token, user: {...user, hasPassword: true}});
          return;
        }

        const credRec = await db.get<AuthCredentialRecord>(
          `AUTH#${user.id}`,
          'CREDENTIAL',
        );
        if (!credRec) {
          res.status(401).json({
            error:
              'Account login not provisioned yet. Contact an Administrator to set your password.',
          });
          return;
        }

        const valid = verifyPassword(
          password,
          credRec.data.salt,
          credRec.data.passwordHash,
        );
        if (!valid) {
          res.status(401).json({error: 'Invalid email or password.'});
          return;
        }

        const token = signSessionToken(user);
        res.json({token, user: {...user, hasPassword: true}});
      } catch (err) {
        next(err);
      }
    },
  );

  // Current Session User
  app.get(
    '/api/auth/me',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      res.json({user: req.authUser});
    },
  );

  // Authenticated Workspace Bootstrap
  app.get(
    '/api/bootstrap',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const [
          memberRecs,
          credRecs,
          teams,
          accessRoles,
          masterRecs,
          projectRecs,
          taskRecs,
        ] = await Promise.all([
          db.scanByEntityType<TeamMember>('TEAM_MEMBER'),
          db.scanByEntityType<AuthCredentialRecord>('AUTH_CREDENTIAL'),
          getTeamConfigs(),
          getAccessRoleConfigs(),
          db.scanByEntityType<MasterTask>('MASTER_TASK'),
          db.scanByEntityType<MovieProject>('PROJECT'),
          db.scanByEntityType<ProjectTask>('PROJECT_TASK'),
        ]);

        const allProjects = projectRecs
          .map((r) => r.data)
          .sort((a, b) => a.releaseDate.localeCompare(b.releaseDate));
        const allMembers = memberRecs.map((r) => r.data);
        const productionHouses = collectAllProductionHouses(
          allProjects,
          allMembers,
        );

        const actor = req.authUser!;
        const isAdmin = actor.roleType === 'Admin';
        const visibleProjects = isAdmin
          ? allProjects
          : allProjects.filter((proj) =>
              canUserAccessProject(actor, proj, allProjects),
            );
        const visibleProjectIds = new Set(visibleProjects.map((p) => p.id));

        const allTasks = taskRecs
          .map((r) => r.data)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
        const visibleTasks = isAdmin
          ? allTasks
          : allTasks.filter((t) => visibleProjectIds.has(t.projectId));

        const credUserIds = new Set(credRecs.map((c) => c.data.userId));
        const envAdminPass = Boolean(process.env.ADMIN_PASSCODE?.trim());

        const teamMembers = allMembers.map((m) => {
          const assignedProductionHouses = getMemberProductionHouses(
            m,
            allProjects,
          );
          const enriched: TeamMember = {
            ...m,
            assignedProductionHouses,
          };
          const assignedMovieIds = deriveAssignedMovieIdsForMember(
            enriched,
            allProjects,
          );
          return {
            ...enriched,
            assignedMovieIds,
            ...(isAdmin
              ? {
                  hasPassword:
                    credUserIds.has(m.id) ||
                    (m.roleType === 'Admin' && envAdminPass),
                }
              : {}),
          };
        });

        const actorHouses = getMemberProductionHouses(actor, allProjects);
        const currentUserWithAssignments: TeamMember = {
          ...actor,
          assignedProductionHouses: actorHouses,
          assignedMovieIds: deriveAssignedMovieIdsForMember(
            {...actor, assignedProductionHouses: actorHouses},
            allProjects,
          ),
        };

        const [hydratedProjects, hydratedTasks] = await Promise.all([
          Promise.all(visibleProjects.map((p) => hydrateProject(p))),
          Promise.all(visibleTasks.map((t) => hydrateTask(t))),
        ]);
        const s3Info = s3Storage.getInfo();

        res.json({
          storageMode: db.getStorageInfo().mode,
          tableName: db.getStorageInfo().tableName,
          s3Bucket: s3Info.bucketName,
          s3Mode: s3Info.mode,
          currentUser: currentUserWithAssignments,
          teamMembers,
          teams,
          accessRoles,
          masterTasks: masterRecs
            .map((r) => r.data)
            .sort((a, b) => a.defaultOffsetDays - b.defaultOffsetDays),
          productionHouses,
          projects: hydratedProjects,
          projectTasks: hydratedTasks,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Admin: User, Role & Password Provisioning (writes directly to DynamoDB)
  app.post(
    '/api/admin/users',
    requireAuth,
    requireRoles('Admin'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const [teams, roles, projectRecs, existingMembers] = await Promise.all([
          getTeamConfigs(),
          getAccessRoleConfigs(),
          db.scanByEntityType<MovieProject>('PROJECT'),
          db.scanByEntityType<TeamMember>('TEAM_MEMBER'),
        ]);

        const name = sanitizeString(req.body?.name, 120);
        const title = sanitizeString(req.body?.title, 120);
        const email = sanitizeString(req.body?.email, 160).toLowerCase();
        const org = sanitizeString(req.body?.org, 80);
        const roleType = sanitizeString(req.body?.roleType, 80);
        const password =
          typeof req.body?.password === 'string' ? req.body.password : '';

        if (
          !name ||
          !title ||
          !email ||
          !email.includes('@') ||
          !isValidTeam(org, teams) ||
          !isValidRole(roleType, roles)
        ) {
          res.status(400).json({error: 'Invalid user details, team, or access role.'});
          return;
        }
        if (password && password.length < 8) {
          res
            .status(400)
            .json({error: 'Password must be at least 8 characters.'});
          return;
        }

        if (
          existingMembers.some(
            (r) => r.data.email.toLowerCase() === email,
          )
        ) {
          res
            .status(409)
            .json({error: 'A team member with that email already exists.'});
          return;
        }

        const allProjects = projectRecs.map((p) => p.data);
        const assignedProductionHouses = sanitizeProductionHouses(
          req.body?.assignedProductionHouses,
        );

        const now = new Date().toISOString();
        const member: TeamMember = {
          id: `mem-${crypto.randomUUID().slice(0, 8)}`,
          name,
          title,
          org,
          roleType,
          email,
          assignedProductionHouses,
        };

        await db.put({
          PK: `USER#${member.id}`,
          SK: 'META',
          entityType: 'TEAM_MEMBER',
          data: member,
          updatedAt: now,
        });

        let hasPassword = false;
        if (password) {
          const {salt, passwordHash} = hashPassword(password);
          await db.put({
            PK: `AUTH#${member.id}`,
            SK: 'CREDENTIAL',
            entityType: 'AUTH_CREDENTIAL',
            data: {
              userId: member.id,
              email,
              salt,
              passwordHash,
              updatedAt: now,
            } satisfies AuthCredentialRecord,
            updatedAt: now,
          });
          hasPassword = true;
        }

        res.status(201).json({
          ...member,
          assignedMovieIds: deriveAssignedMovieIdsForMember(member, allProjects),
          hasPassword,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.put(
    '/api/admin/users/:id',
    requireAuth,
    requireRoles('Admin'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const id = sanitizeString(req.params.id, 64);
        const [existing, teams, roles, projectRecs] = await Promise.all([
          db.get<TeamMember>(`USER#${id}`, 'META'),
          getTeamConfigs(),
          getAccessRoleConfigs(),
          db.scanByEntityType<MovieProject>('PROJECT'),
        ]);
        if (!existing) {
          res.status(404).json({error: 'User not found.'});
          return;
        }

        const prev = existing.data;
        const org =
          typeof req.body?.org === 'string'
            ? sanitizeString(req.body.org, 80)
            : prev.org;
        const roleType =
          typeof req.body?.roleType === 'string'
            ? sanitizeString(req.body.roleType, 80)
            : prev.roleType;
        const email =
          sanitizeString(req.body?.email, 160).toLowerCase() || prev.email;
        const password =
          typeof req.body?.password === 'string' ? req.body.password : '';

        if (!isValidTeam(org, teams) || !isValidRole(roleType, roles)) {
          res.status(400).json({error: 'Invalid team or access role.'});
          return;
        }
        if (password && password.length < 8) {
          res
            .status(400)
            .json({error: 'Password must be at least 8 characters.'});
          return;
        }

        const allMembers = await db.scanByEntityType<TeamMember>('TEAM_MEMBER');
        if (
          email !== prev.email.toLowerCase() &&
          allMembers.some(
            (m) => m.data.id !== id && m.data.email.toLowerCase() === email,
          )
        ) {
          res
            .status(409)
            .json({error: 'Another team member already uses that email.'});
          return;
        }

        // Prevent demoting the very last Admin
        if (prev.roleType === 'Admin' && roleType !== 'Admin') {
          const adminCount = allMembers.filter(
            (m) => m.data.roleType === 'Admin',
          ).length;
          if (adminCount <= 1) {
            res
              .status(400)
              .json({error: 'At least one Admin user must remain active.'});
            return;
          }
        }

        const allProjects = projectRecs.map((p) => p.data);
        const assignedProductionHouses: string[] = Array.isArray(
          req.body?.assignedProductionHouses,
        )
          ? sanitizeProductionHouses(req.body.assignedProductionHouses)
          : getMemberProductionHouses(prev, allProjects);

        const now = new Date().toISOString();
        const {assignedMovieIds: _legacyMovieIds, ...prevRest} = prev;
        const updated: TeamMember = {
          ...prevRest,
          name: sanitizeString(req.body?.name, 120) || prev.name,
          title: sanitizeString(req.body?.title, 120) || prev.title,
          email,
          org,
          roleType,
          assignedProductionHouses,
        };

        await db.put({
          PK: `USER#${id}`,
          SK: 'META',
          entityType: 'TEAM_MEMBER',
          data: updated,
          updatedAt: now,
        });

        if (password) {
          const {salt, passwordHash} = hashPassword(password);
          await db.put({
            PK: `AUTH#${id}`,
            SK: 'CREDENTIAL',
            entityType: 'AUTH_CREDENTIAL',
            data: {
              userId: id,
              email,
              salt,
              passwordHash,
              updatedAt: now,
            } satisfies AuthCredentialRecord,
            updatedAt: now,
          });
        }

        const cred = await db.get<AuthCredentialRecord>(
          `AUTH#${id}`,
          'CREDENTIAL',
        );
        res.json({
          ...updated,
          assignedMovieIds: deriveAssignedMovieIdsForMember(updated, allProjects),
          hasPassword: Boolean(cred),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/admin/users/:id',
    requireAuth,
    requireRoles('Admin'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const id = sanitizeString(req.params.id, 64);
        if (req.authUser?.id === id) {
          res
            .status(400)
            .json({error: 'Cannot delete the currently signed-in Admin account.'});
          return;
        }
        await Promise.all([
          db.delete(`USER#${id}`, 'META'),
          db.delete(`AUTH#${id}`, 'CREDENTIAL'),
        ]);
        res.json({deleted: true, id});
      } catch (err) {
        next(err);
      }
    },
  );

  // Admin: Teams Management (Add / Edit / Delete)
  app.post(
    '/api/admin/teams',
    requireAuth,
    requireRoles('Admin'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const name = sanitizeString(req.body?.name, 64);
        const description = sanitizeString(req.body?.description, 240);
        if (!name) {
          res.status(400).json({error: 'Team name is required.'});
          return;
        }
        const teams = await getTeamConfigs();
        if (teams.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
          res.status(409).json({error: `Team "${name}" already exists.`});
          return;
        }

        const now = new Date().toISOString();
        const team: TeamConfig = {
          id: `team-${crypto.randomUUID().slice(0, 8)}`,
          name,
          description,
          isSystem: false,
          updatedAt: now,
        };

        await db.put({
          PK: `CONFIG#TEAM#${team.id}`,
          SK: 'META',
          entityType: 'TEAM_CONFIG',
          data: team,
          updatedAt: now,
        });
        res.status(201).json(team);
      } catch (err) {
        next(err);
      }
    },
  );

  app.put(
    '/api/admin/teams/:id',
    requireAuth,
    requireRoles('Admin'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const id = sanitizeString(req.params.id, 64);
        const existing = await db.get<TeamConfig>(`CONFIG#TEAM#${id}`, 'META');
        if (!existing) {
          res.status(404).json({error: 'Team not found.'});
          return;
        }

        const prev = existing.data;
        const name = sanitizeString(req.body?.name, 64) || prev.name;
        const description =
          typeof req.body?.description === 'string'
            ? sanitizeString(req.body.description, 240)
            : prev.description || '';

        const teams = await getTeamConfigs();
        if (
          teams.some(
            (t) => t.id !== id && t.name.toLowerCase() === name.toLowerCase(),
          )
        ) {
          res.status(409).json({error: `Team "${name}" already exists.`});
          return;
        }

        const now = new Date().toISOString();
        const updated: TeamConfig = {
          ...prev,
          name,
          description,
          updatedAt: now,
        };

        await db.put({
          PK: `CONFIG#TEAM#${id}`,
          SK: 'META',
          entityType: 'TEAM_CONFIG',
          data: updated,
          updatedAt: now,
        });

        // Cascade rename to members, master tasks, projects, and project tasks
        if (name !== prev.name) {
          const [memberRecs, masterRecs, projRecs, taskRecs] = await Promise.all([
            db.scanByEntityType<TeamMember>('TEAM_MEMBER'),
            db.scanByEntityType<MasterTask>('MASTER_TASK'),
            db.scanByEntityType<MovieProject>('PROJECT'),
            db.scanByEntityType<ProjectTask>('PROJECT_TASK'),
          ]);

          for (const rec of memberRecs) {
            if (rec.data.org === prev.name) {
              await db.put({
                ...rec,
                data: {...rec.data, org: name},
                updatedAt: now,
              });
            }
          }
          for (const rec of masterRecs) {
            if (rec.data.defaultTeam === prev.name) {
              await db.put({
                ...rec,
                data: {...rec.data, defaultTeam: name, updatedAt: now},
                updatedAt: now,
              });
            }
          }
          for (const rec of projRecs) {
            if (rec.data.approvalHierarchy.some((s) => s.org === prev.name)) {
              await db.put({
                ...rec,
                data: {
                  ...rec.data,
                  approvalHierarchy: rec.data.approvalHierarchy.map((s) =>
                    s.org === prev.name ? {...s, org: name} : s,
                  ),
                  updatedAt: now,
                },
                updatedAt: now,
              });
            }
          }
          for (const rec of taskRecs) {
            const changedTeam = rec.data.team === prev.name;
            const changedChain = rec.data.approvalChain.some(
              (s) => s.org === prev.name,
            );
            if (changedTeam || changedChain) {
              await db.put({
                ...rec,
                data: {
                  ...rec.data,
                  team: changedTeam ? name : rec.data.team,
                  approvalChain: rec.data.approvalChain.map((s) =>
                    s.org === prev.name ? {...s, org: name} : s,
                  ),
                  updatedAt: now,
                },
                updatedAt: now,
              });
            }
          }
        }

        res.json(updated);
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/admin/teams/:id',
    requireAuth,
    requireRoles('Admin'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const id = sanitizeString(req.params.id, 64);
        const existing = await db.get<TeamConfig>(`CONFIG#TEAM#${id}`, 'META');
        if (!existing) {
          res.status(404).json({error: 'Team not found.'});
          return;
        }
        const [teams, memberRecs] = await Promise.all([
          getTeamConfigs(),
          db.scanByEntityType<TeamMember>('TEAM_MEMBER'),
        ]);
        if (teams.length <= 1) {
          res
            .status(400)
            .json({error: 'At least one Team must remain configured.'});
          return;
        }
        const assignedUsers = memberRecs.filter(
          (r) => r.data.org === existing.data.name,
        ).length;
        if (assignedUsers > 0) {
          res.status(400).json({
            error: `Cannot delete team "${existing.data.name}" while ${assignedUsers} user(s) belong to it. Reassign those users first.`,
          });
          return;
        }

        await db.delete(`CONFIG#TEAM#${id}`, 'META');
        res.json({deleted: true, id});
      } catch (err) {
        next(err);
      }
    },
  );

  // Admin: Access Roles Management (Add / Edit / Delete)
  app.post(
    '/api/admin/roles',
    requireAuth,
    requireRoles('Admin'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const name = sanitizeString(req.body?.name, 64);
        const rawSections = Array.isArray(req.body?.allowedSections)
          ? req.body.allowedSections
          : [];
        const allowedSections: NavSection[] = Array.from(
          new Set(
            rawSections
              .map((s: unknown) => sanitizeString(s, 32) as NavSection)
              .filter((s: NavSection) => ALL_NAV_SECTIONS.includes(s)),
          ),
        );
        const tierNum = Number(req.body?.approvalTierLimit ?? 0);
        const approvalTierLimit = (
          tierNum >= 0 && tierNum <= 3 ? Math.round(tierNum) : 0
        ) as 0 | 1 | 2 | 3;

        if (!name) {
          res.status(400).json({error: 'Access role name is required.'});
          return;
        }
        if (allowedSections.length === 0) {
          res
            .status(400)
            .json({error: 'Select at least one accessible menu section.'});
          return;
        }

        const roles = await getAccessRoleConfigs();
        if (roles.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
          res.status(409).json({error: `Access role "${name}" already exists.`});
          return;
        }

        const now = new Date().toISOString();
        const role: AccessRoleConfig = {
          id: `role-${crypto.randomUUID().slice(0, 8)}`,
          name,
          allowedSections,
          approvalTierLimit,
          isSystem: false,
          updatedAt: now,
        };

        await db.put({
          PK: `CONFIG#ROLE#${role.id}`,
          SK: 'META',
          entityType: 'ROLE_CONFIG',
          data: role,
          updatedAt: now,
        });
        res.status(201).json(role);
      } catch (err) {
        next(err);
      }
    },
  );

  app.put(
    '/api/admin/roles/:id',
    requireAuth,
    requireRoles('Admin'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const id = sanitizeString(req.params.id, 64);
        const existing = await db.get<AccessRoleConfig>(
          `CONFIG#ROLE#${id}`,
          'META',
        );
        if (!existing) {
          res.status(404).json({error: 'Access role not found.'});
          return;
        }

        const prev = existing.data;
        const isCoreAdmin = prev.name === 'Admin';
        const name = isCoreAdmin
          ? 'Admin'
          : sanitizeString(req.body?.name, 64) || prev.name;

        const rawSections = Array.isArray(req.body?.allowedSections)
          ? req.body.allowedSections
          : prev.allowedSections;
        let allowedSections: NavSection[] = Array.from(
          new Set(
            rawSections
              .map((s: unknown) => sanitizeString(s, 32) as NavSection)
              .filter((s: NavSection) => ALL_NAV_SECTIONS.includes(s)),
          ),
        );
        if (isCoreAdmin) {
          allowedSections = [...ALL_NAV_SECTIONS];
        }
        if (allowedSections.length === 0) {
          res
            .status(400)
            .json({error: 'Select at least one accessible menu section.'});
          return;
        }

        const tierNum = Number(
          req.body?.approvalTierLimit ?? prev.approvalTierLimit,
        );
        const approvalTierLimit = (
          isCoreAdmin
            ? 3
            : tierNum >= 0 && tierNum <= 3
              ? Math.round(tierNum)
              : prev.approvalTierLimit
        ) as 0 | 1 | 2 | 3;

        const roles = await getAccessRoleConfigs();
        if (
          roles.some(
            (r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase(),
          )
        ) {
          res.status(409).json({error: `Access role "${name}" already exists.`});
          return;
        }

        const now = new Date().toISOString();
        const updated: AccessRoleConfig = {
          ...prev,
          name,
          allowedSections,
          approvalTierLimit,
          updatedAt: now,
        };

        await db.put({
          PK: `CONFIG#ROLE#${id}`,
          SK: 'META',
          entityType: 'ROLE_CONFIG',
          data: updated,
          updatedAt: now,
        });

        // Cascade role name changes to team members
        if (name !== prev.name) {
          const memberRecs = await db.scanByEntityType<TeamMember>('TEAM_MEMBER');
          for (const rec of memberRecs) {
            if (rec.data.roleType === prev.name) {
              await db.put({
                ...rec,
                data: {...rec.data, roleType: name},
                updatedAt: now,
              });
            }
          }
        }

        res.json(updated);
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/admin/roles/:id',
    requireAuth,
    requireRoles('Admin'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const id = sanitizeString(req.params.id, 64);
        const existing = await db.get<AccessRoleConfig>(
          `CONFIG#ROLE#${id}`,
          'META',
        );
        if (!existing) {
          res.status(404).json({error: 'Access role not found.'});
          return;
        }
        if (existing.data.name === 'Admin') {
          res
            .status(400)
            .json({error: 'The core Admin role cannot be deleted.'});
          return;
        }

        const memberRecs = await db.scanByEntityType<TeamMember>('TEAM_MEMBER');
        const usedBy = memberRecs.filter(
          (r) => r.data.roleType === existing.data.name,
        ).length;
        if (usedBy > 0) {
          res.status(400).json({
            error: `Cannot delete role "${existing.data.name}" while ${usedBy} user(s) hold it. Reassign those users first.`,
          });
          return;
        }

        await db.delete(`CONFIG#ROLE#${id}`, 'META');
        res.json({deleted: true, id});
      } catch (err) {
        next(err);
      }
    },
  );

  // Admin: Live DynamoDB Table Inspector & Read/Write Verification
  app.get(
    '/api/admin/dynamodb-inspect',
    requireAuth,
    requireRoles('Admin'),
    async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const all = await db.scanAll();
        const countsByEntity: Record<string, number> = {};
        const records: DynamoInspectRecord[] = all.map((item) => {
          countsByEntity[item.entityType] =
            (countsByEntity[item.entityType] || 0) + 1;

          let summary = '';
          const d = item.data as Record<string, unknown>;
          if (item.entityType === 'AUTH_CREDENTIAL') {
            summary = `Credential hash stored for ${String(d?.email || d?.userId || '')}`;
          } else if (item.entityType === 'TEAM_MEMBER') {
            summary = `${String(d?.name || '')} (${String(d?.roleType || '')})`;
          } else if (item.entityType === 'TEAM_CONFIG') {
            summary = `Team · ${String(d?.name || '')}`;
          } else if (item.entityType === 'ROLE_CONFIG') {
            summary = `Role · ${String(d?.name || '')}`;
          } else if (item.entityType === 'MASTER_TASK') {
            summary = `${String(d?.code || '')} · ${String(d?.title || '')}`;
          } else if (item.entityType === 'PROJECT') {
            summary = `${String(d?.code || '')} · ${String(d?.title || '')}`;
          } else if (item.entityType === 'PROJECT_TASK') {
            summary = `${String(d?.code || '')} · ${String(d?.status || '')}`;
          }

          return {
            PK: item.PK,
            SK: item.SK,
            entityType: item.entityType,
            updatedAt: item.updatedAt,
            summary,
          };
        });

        const info = db.getStorageInfo();
        res.json({
          storageMode: info.mode,
          tableName: info.tableName,
          region: info.region,
          endpoint: info.endpoint,
          keySchema: info.keySchema,
          connectionError: info.connectionError,
          totalItems: all.length,
          countsByEntity,
          records: records.sort((a, b) => a.PK.localeCompare(b.PK)),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/admin/dynamodb-test',
    requireAuth,
    requireRoles('Admin'),
    async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        await db.init(true);
        const started = Date.now();
        const testPK = 'SYSTEM#HEALTHCHECK';
        const testSK = `PING#${started}`;
        const now = new Date().toISOString();

        await db.put({
          PK: testPK,
          SK: testSK,
          entityType: 'SYSTEM_TEST',
          data: {verifiedAt: now},
          updatedAt: now,
        });
        const fetched = await db.get<{verifiedAt: string}>(testPK, testSK);
        await db.delete(testPK, testSK);

        const latencyMs = Date.now() - started;
        res.json({
          ok: Boolean(fetched && fetched.data.verifiedAt === now),
          latencyMs,
          tableName: db.getStorageInfo().tableName,
          storageMode: db.getStorageInfo().mode,
          verifiedAt: now,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/admin/dynamodb-seed',
    requireAuth,
    requireRoles('Admin'),
    async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        await db.init(true);
        await ensureSeeded();
        const all = await db.scanAll();
        const info = db.getStorageInfo();
        res.json({
          ok: true,
          totalItems: all.length,
          tableName: info.tableName,
          storageMode: info.mode,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Team members creation (Admin or users with Project Configuration permission)
  app.post(
    '/api/team-members',
    requireAuth,
    requireSectionPermission('configuration'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const [teams, roles, projectRecs, existingMembers] = await Promise.all([
          getTeamConfigs(),
          getAccessRoleConfigs(),
          db.scanByEntityType<MovieProject>('PROJECT'),
          db.scanByEntityType<TeamMember>('TEAM_MEMBER'),
        ]);

        const name = sanitizeString(req.body?.name, 120);
        const title = sanitizeString(req.body?.title, 120);
        const email = sanitizeString(req.body?.email, 160).toLowerCase();
        const org = sanitizeString(req.body?.org, 80);
        const roleType = sanitizeString(req.body?.roleType, 80);
        const password =
          typeof req.body?.password === 'string' ? req.body.password : '';

        if (!name || !title || !email || !email.includes('@') || !isValidTeam(org, teams)) {
          res.status(400).json({error: 'Invalid team member fields or team.'});
          return;
        }
        if (!isValidRole(roleType, roles)) {
          res.status(400).json({error: 'Invalid member role type.'});
          return;
        }
        if (roleType === 'Admin' && req.authUser?.roleType !== 'Admin') {
          res
            .status(403)
            .json({error: 'Only an Admin can create another Admin account.'});
          return;
        }
        if (password && password.length < 8) {
          res
            .status(400)
            .json({error: 'Initial login password must be at least 8 characters.'});
          return;
        }
        if (
          existingMembers.some((r) => r.data.email.toLowerCase() === email)
        ) {
          res
            .status(409)
            .json({error: 'A team member with that email already exists.'});
          return;
        }

        const actor = req.authUser!;
        const allProjects = projectRecs.map((p) => p.data);
        let assignedProductionHouses = sanitizeProductionHouses(
          req.body?.assignedProductionHouses,
        );

        // Non-admin managers can only grant access to Production Houses they belong to
        if (actor.roleType !== 'Admin') {
          const actorHousesNorm = new Set(
            getMemberProductionHouses(actor, allProjects).map((h) =>
              normalizeProductionHouse(h),
            ),
          );
          assignedProductionHouses = assignedProductionHouses.filter((h) =>
            actorHousesNorm.has(normalizeProductionHouse(h)),
          );
        }

        const now = new Date().toISOString();
        const member: TeamMember = {
          id: `mem-${crypto.randomUUID().slice(0, 8)}`,
          name,
          title,
          org,
          roleType,
          email,
          assignedProductionHouses,
        };
        await db.put({
          PK: `USER#${member.id}`,
          SK: 'META',
          entityType: 'TEAM_MEMBER',
          data: member,
          updatedAt: now,
        });

        let hasPassword = false;
        if (password) {
          const {salt, passwordHash} = hashPassword(password);
          await db.put({
            PK: `AUTH#${member.id}`,
            SK: 'CREDENTIAL',
            entityType: 'AUTH_CREDENTIAL',
            data: {
              userId: member.id,
              email,
              salt,
              passwordHash,
              updatedAt: now,
            } satisfies AuthCredentialRecord,
            updatedAt: now,
          });
          hasPassword = true;
        }

        res.status(201).json({
          ...member,
          assignedMovieIds: deriveAssignedMovieIdsForMember(member, allProjects),
          hasPassword,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Assign or remove a user for a project's Production House
  app.post(
    '/api/projects/:projectId/production-house-members',
    requireAuth,
    requireSectionPermission('configuration'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = req.authUser!;
        const projectId = sanitizeString(req.params.projectId, 64);
        const memberId = sanitizeString(req.body?.memberId, 64);
        const assigned = Boolean(req.body?.assigned);

        if (!projectId || !memberId) {
          res.status(400).json({error: 'Project ID and member ID are required.'});
          return;
        }

        const [projRec, memberRec, projectRecs] = await Promise.all([
          db.get<MovieProject>(`PROJECT#${projectId}`, 'META'),
          db.get<TeamMember>(`USER#${memberId}`, 'META'),
          db.scanByEntityType<MovieProject>('PROJECT'),
        ]);
        if (!projRec) {
          res.status(404).json({error: 'Movie project not found.'});
          return;
        }
        if (!memberRec) {
          res.status(404).json({error: 'Team member not found.'});
          return;
        }

        const allProjects = projectRecs.map((p) => p.data);
        if (!(await userCanAccessProject(actor, projRec.data, allProjects))) {
          res.status(403).json({
            error: 'You do not have access to this Production House.',
          });
          return;
        }

        const targetHouse = projRec.data.productionHouse.trim();
        const targetNorm = normalizeProductionHouse(targetHouse);
        if (!targetNorm) {
          res
            .status(400)
            .json({error: 'Project does not have a valid Production House.'});
          return;
        }

        const prevMember = memberRec.data;
        const currentHouses = getMemberProductionHouses(prevMember, allProjects);
        const nextHouses = assigned
          ? currentHouses.some((h) => normalizeProductionHouse(h) === targetNorm)
            ? currentHouses
            : [...currentHouses, targetHouse]
          : currentHouses.filter(
              (h) => normalizeProductionHouse(h) !== targetNorm,
            );

        const now = new Date().toISOString();
        const {assignedMovieIds: _legacyMovieIds, ...prevClean} = prevMember;
        const updatedMember: TeamMember = {
          ...prevClean,
          assignedProductionHouses: nextHouses,
        };

        await db.put({
          PK: `USER#${memberId}`,
          SK: 'META',
          entityType: 'TEAM_MEMBER',
          data: updatedMember,
          updatedAt: now,
        });

        res.json({
          member: {
            ...updatedMember,
            assignedMovieIds: deriveAssignedMovieIdsForMember(
              updatedMember,
              allProjects,
            ),
          },
          productionHouse: targetHouse,
          assigned,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Master Task Library CRUD
  app.post(
    '/api/master-tasks',
    requireAuth,
    requireSectionPermission('library'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const teams = await getTeamConfigs();
        const code = sanitizeString(req.body?.code, 24);
        const title = sanitizeString(req.body?.title, 180);
        const description = sanitizeString(req.body?.description, 1000);
        const phase = req.body?.phase;
        const defaultTeam = req.body?.defaultTeam;
        const priority = req.body?.priority;
        const approvalTiers = Number(req.body?.approvalTiers);
        const defaultOffsetDays = Number(req.body?.defaultOffsetDays);

        if (
          !code ||
          !title ||
          !isValidPhase(phase) ||
          !isValidTeam(defaultTeam, teams) ||
          !isValidPriority(priority) ||
          !isValidTier(approvalTiers) ||
          Number.isNaN(defaultOffsetDays)
        ) {
          res.status(400).json({error: 'Invalid master task fields.'});
          return;
        }

        const rawChecklist = Array.isArray(req.body?.checklist)
          ? req.body.checklist
          : [];
        const checklist: ChecklistSubItem[] = rawChecklist
          .slice(0, 30)
          .map((item: unknown) => {
            const obj = item as Partial<ChecklistSubItem>;
            return {
              id:
                sanitizeString(obj?.id, 40) ||
                `chk-${crypto.randomUUID().slice(0, 8)}`,
              label: sanitizeString(obj?.label, 240),
              required: Boolean(obj?.required),
            };
          })
          .filter((item: ChecklistSubItem) => item.label.length > 0);

        const defaultApprovers: ApprovalStepConfig[] = Array.isArray(
          req.body?.defaultApprovers,
        )
          ? req.body.defaultApprovers.slice(0, approvalTiers)
          : [];

        const now = new Date().toISOString();
        const task: MasterTask = {
          id: `mt-${crypto.randomUUID().slice(0, 8)}`,
          code,
          title,
          phase,
          description,
          defaultTeam,
          defaultOffsetDays: Math.max(
            -365,
            Math.min(365, Math.round(defaultOffsetDays)),
          ),
          priority,
          approvalTiers,
          defaultApprovers,
          checklist,
          active: true,
          updatedAt: now,
        };

        await db.put({
          PK: `MASTER_TASK#${task.id}`,
          SK: 'META',
          entityType: 'MASTER_TASK',
          data: task,
          updatedAt: now,
        });

        res.status(201).json(task);
      } catch (err) {
        next(err);
      }
    },
  );

  app.put(
    '/api/master-tasks/:id',
    requireAuth,
    requireSectionPermission('library'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const id = sanitizeString(req.params.id, 64);
        const [existing, teams] = await Promise.all([
          db.get<MasterTask>(`MASTER_TASK#${id}`, 'META'),
          getTeamConfigs(),
        ]);
        if (!existing) {
          res.status(404).json({error: 'Master task not found.'});
          return;
        }

        const prev = existing.data;
        const phase = req.body?.phase ?? prev.phase;
        const defaultTeam = req.body?.defaultTeam ?? prev.defaultTeam;
        const priority = req.body?.priority ?? prev.priority;
        const approvalTiers = Number(req.body?.approvalTiers ?? prev.approvalTiers);
        const defaultOffsetDays = Number(
          req.body?.defaultOffsetDays ?? prev.defaultOffsetDays,
        );

        if (
          !isValidPhase(phase) ||
          !isValidTeam(defaultTeam, teams) ||
          !isValidPriority(priority) ||
          !isValidTier(approvalTiers) ||
          Number.isNaN(defaultOffsetDays)
        ) {
          res.status(400).json({error: 'Invalid master task update payload.'});
          return;
        }

        const checklist: ChecklistSubItem[] = Array.isArray(req.body?.checklist)
          ? req.body.checklist
              .slice(0, 30)
              .map((item: unknown) => {
                const obj = item as Partial<ChecklistSubItem>;
                return {
                  id:
                    sanitizeString(obj?.id, 40) ||
                    `chk-${crypto.randomUUID().slice(0, 8)}`,
                  label: sanitizeString(obj?.label, 240),
                  required: Boolean(obj?.required),
                };
              })
              .filter((c: ChecklistSubItem) => c.label.length > 0)
          : prev.checklist;

        const now = new Date().toISOString();
        const updated: MasterTask = {
          ...prev,
          code: sanitizeString(req.body?.code, 24) || prev.code,
          title: sanitizeString(req.body?.title, 180) || prev.title,
          description:
            typeof req.body?.description === 'string'
              ? sanitizeString(req.body.description, 1000)
              : prev.description,
          phase,
          defaultTeam,
          defaultOffsetDays: Math.max(
            -365,
            Math.min(365, Math.round(defaultOffsetDays)),
          ),
          priority,
          approvalTiers,
          defaultApprovers: Array.isArray(req.body?.defaultApprovers)
            ? req.body.defaultApprovers.slice(0, approvalTiers)
            : prev.defaultApprovers.slice(0, approvalTiers),
          checklist,
          active:
            typeof req.body?.active === 'boolean'
              ? req.body.active
              : prev.active,
          updatedAt: now,
        };

        await db.put({
          PK: `MASTER_TASK#${id}`,
          SK: 'META',
          entityType: 'MASTER_TASK',
          data: updated,
          updatedAt: now,
        });

        res.json(updated);
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/master-tasks/:id',
    requireAuth,
    requireSectionPermission('library'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const id = sanitizeString(req.params.id, 64);
        await db.delete(`MASTER_TASK#${id}`, 'META');
        res.json({deleted: true, id});
      } catch (err) {
        next(err);
      }
    },
  );

  // Movie Onboarding & Projects CRUD
  app.post(
    '/api/projects',
    requireAuth,
    requireSectionPermission('onboarding'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = req.authUser!;
        const title = sanitizeString(req.body?.title, 160);
        const code = sanitizeString(req.body?.code, 32);
        const director = sanitizeString(req.body?.director, 120);
        const productionHouse = sanitizeString(req.body?.productionHouse, 160);
        const genre = sanitizeString(req.body?.genre, 80);
        const releaseDate = sanitizeString(req.body?.releaseDate, 20);
        const territory = sanitizeString(req.body?.territory, 160);
        const budgetTier = req.body?.budgetTier;
        const posterUrl = sanitizeString(req.body?.posterUrl, 260000);
        const rawPosterS3Key = sanitizeString(req.body?.posterS3Key, 300);
        const synopsis = sanitizeString(req.body?.synopsis, 1000);

        if (rawPosterS3Key && !isValidS3Key(rawPosterS3Key)) {
          res.status(400).json({error: 'Invalid poster S3 key.'});
          return;
        }

        if (
          !title ||
          !director ||
          !productionHouse ||
          !releaseDate ||
          !isValidBudgetTier(budgetTier) ||
          (!rawPosterS3Key && !isValidPosterRef(posterUrl))
        ) {
          res.status(400).json({error: 'Invalid movie project details.'});
          return;
        }

        const selectedMasterIds: string[] = Array.isArray(
          req.body?.selectedMasterTaskIds,
        )
          ? req.body.selectedMasterTaskIds.map((id: unknown) =>
              sanitizeString(id, 64),
            )
          : [];

        const [projectRecs, masterRecs] = await Promise.all([
          db.scanByEntityType<MovieProject>('PROJECT'),
          db.scanByEntityType<MasterTask>('MASTER_TASK'),
        ]);
        const existingProjects = projectRecs.map((p) => p.data);

        const rawHierarchy: ApprovalStepConfig[] = Array.isArray(
          req.body?.approvalHierarchy,
        )
          ? req.body.approvalHierarchy
          : [];

        const approvalHierarchy: ApprovalStepConfig[] =
          rawHierarchy.length > 0
            ? rawHierarchy
            : [
                {
                  tier: 1,
                  roleLabel: 'Campaign / Unit Lead',
                  org: 'iHorse',
                  approverId: '',
                  approverName: 'Unassigned',
                },
                {
                  tier: 2,
                  roleLabel: 'iHorse Creative Director',
                  org: 'iHorse',
                  approverId: '',
                  approverName: 'Unassigned',
                },
                {
                  tier: 3,
                  roleLabel: 'Production Executive Sign-Off',
                  org: 'Production',
                  approverId: '',
                  approverName: 'Unassigned',
                },
              ];

        const now = new Date().toISOString();
        const project: MovieProject = {
          id: `proj-${crypto.randomUUID().slice(0, 8)}`,
          code:
            code ||
            `IHP-${releaseDate.slice(0, 4)}-${Math.floor(10 + Math.random() * 89)}`,
          title,
          director,
          productionHouse,
          genre: genre || 'Feature Film',
          releaseDate,
          territory: territory || 'Global Theatrical',
          budgetTier,
          status: 'Active Campaign',
          posterUrl:
            posterUrl ||
            '/src/assets/images/poster_obsidian_horizon_1796231133411.jpg',
          ...(rawPosterS3Key ? {posterS3Key: rawPosterS3Key} : {}),
          synopsis,
          approvalHierarchy,
          teamMemberIds: [],
          createdAt: now,
          updatedAt: now,
        };

        await db.put({
          PK: `PROJECT#${project.id}`,
          SK: 'META',
          entityType: 'PROJECT',
          data: project,
          updatedAt: now,
        });

        // Ensure a non-Admin creator retains access if they onboarded a new Production House
        if (
          actor.roleType !== 'Admin' &&
          !memberHasProductionHouse(actor, productionHouse, existingProjects)
        ) {
          const prevHouses = getMemberProductionHouses(actor, existingProjects);
          const {assignedMovieIds: _legacyIds, ...actorClean} = actor;
          await db.put({
            PK: `USER#${actor.id}`,
            SK: 'META',
            entityType: 'TEAM_MEMBER',
            data: {
              ...actorClean,
              assignedProductionHouses: [...prevHouses, productionHouse],
            },
            updatedAt: now,
          });
        }

        const masterMap = new Map(masterRecs.map((r) => [r.data.id, r.data]));

        const createdTasks: ProjectTask[] = [];
        for (const mtId of selectedMasterIds) {
          const mt = masterMap.get(mtId);
          if (!mt) continue;
          const pt: ProjectTask = {
            id: `${project.id}-${mt.id}-${crypto.randomUUID().slice(0, 4)}`,
            projectId: project.id,
            masterTaskId: mt.id,
            code: mt.code,
            title: mt.title,
            phase: mt.phase,
            description: mt.description,
            team: mt.defaultTeam,
            assigneeId: '',
            assigneeName: 'Unassigned',
            dueDate: addDaysToIsoDate(project.releaseDate, mt.defaultOffsetDays),
            priority: mt.priority,
            status: 'Not Started',
            currentTier: 0,
            maxTiers: mt.approvalTiers,
            approvalChain: approvalHierarchy.slice(0, mt.approvalTiers),
            checklist: mt.checklist.map((c) => ({...c, completed: false})),
            executionNotes: '',
            deliverableUrl: '',
            auditLog: [
              {
                id: `aud-${crypto.randomUUID().slice(0, 8)}`,
                timestamp: now,
                actorId: actor.id,
                actorName: actor.name,
                actorRole: actor.title,
                action: 'Created',
                note: `Onboarded from Master Library (${mt.code})`,
              },
            ],
            updatedAt: now,
          };

          await db.put({
            PK: `PROJECT#${project.id}`,
            SK: `TASK#${pt.id}`,
            entityType: 'PROJECT_TASK',
            data: pt,
            updatedAt: now,
          });
          createdTasks.push(pt);
        }

        const hydratedProj = await hydrateProject(project);
        res.status(201).json({project: hydratedProj, tasks: createdTasks});
      } catch (err) {
        next(err);
      }
    },
  );

  app.put(
    '/api/projects/:id',
    requireAuth,
    requireAnySectionPermission('configuration', 'onboarding'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = req.authUser!;
        const id = sanitizeString(req.params.id, 64);
        const existing = await db.get<MovieProject>(`PROJECT#${id}`, 'META');
        if (!existing) {
          res.status(404).json({error: 'Movie project not found.'});
          return;
        }
        if (!(await userCanAccessProject(actor, existing.data))) {
          res.status(403).json({
            error: 'You are not assigned to this movie Production House.',
          });
          return;
        }

        const prev = existing.data;
        const status = req.body?.status ?? prev.status;
        const budgetTier = req.body?.budgetTier ?? prev.budgetTier;
        const posterUrl =
          typeof req.body?.posterUrl === 'string'
            ? sanitizeString(req.body.posterUrl, 260000)
            : prev.posterUrl;
        const hasPosterS3Field = Object.prototype.hasOwnProperty.call(
          req.body || {},
          'posterS3Key',
        );
        const requestedPosterS3Key = hasPosterS3Field
          ? sanitizeString(req.body?.posterS3Key, 300)
          : prev.posterS3Key;

        if (requestedPosterS3Key && !isValidS3Key(requestedPosterS3Key)) {
          res.status(400).json({error: 'Invalid poster S3 key.'});
          return;
        }

        if (
          !isValidProjectStatus(status) ||
          !isValidBudgetTier(budgetTier) ||
          (!requestedPosterS3Key && !isValidPosterRef(posterUrl))
        ) {
          res.status(400).json({error: 'Invalid project configuration.'});
          return;
        }

        const nextProductionHouse =
          sanitizeString(req.body?.productionHouse, 160) || prev.productionHouse;

        const now = new Date().toISOString();
        const updated: MovieProject = {
          ...prev,
          code: sanitizeString(req.body?.code, 32) || prev.code,
          title: sanitizeString(req.body?.title, 160) || prev.title,
          director: sanitizeString(req.body?.director, 120) || prev.director,
          productionHouse: nextProductionHouse,
          genre: sanitizeString(req.body?.genre, 80) || prev.genre,
          releaseDate:
            sanitizeString(req.body?.releaseDate, 20) || prev.releaseDate,
          territory: sanitizeString(req.body?.territory, 160) || prev.territory,
          budgetTier,
          status,
          posterUrl: posterUrl || prev.posterUrl,
          posterS3Key: requestedPosterS3Key || undefined,
          synopsis:
            typeof req.body?.synopsis === 'string'
              ? sanitizeString(req.body.synopsis, 1000)
              : prev.synopsis,
          approvalHierarchy: Array.isArray(req.body?.approvalHierarchy)
            ? req.body.approvalHierarchy
            : prev.approvalHierarchy,
          updatedAt: now,
        };

        await db.put({
          PK: `PROJECT#${id}`,
          SK: 'META',
          entityType: 'PROJECT',
          data: updated,
          updatedAt: now,
        });

        // If a non-Admin renamed the movie's Production House, preserve their access
        if (
          actor.roleType !== 'Admin' &&
          normalizeProductionHouse(nextProductionHouse) !==
            normalizeProductionHouse(prev.productionHouse)
        ) {
          const allProjects = (
            await db.scanByEntityType<MovieProject>('PROJECT')
          ).map((p) => p.data);
          if (!memberHasProductionHouse(actor, nextProductionHouse, allProjects)) {
            const prevHouses = getMemberProductionHouses(actor, allProjects);
            const {assignedMovieIds: _legacyIds, ...actorClean} = actor;
            await db.put({
              PK: `USER#${actor.id}`,
              SK: 'META',
              entityType: 'TEAM_MEMBER',
              data: {
                ...actorClean,
                assignedProductionHouses: [...prevHouses, nextProductionHouse],
              },
              updatedAt: now,
            });
          }
        }

        res.json(await hydrateProject(updated));
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/projects/:id',
    requireAuth,
    requireAnySectionPermission('configuration', 'onboarding'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = req.authUser!;
        const id = sanitizeString(req.params.id, 64);
        const existing = await db.get<MovieProject>(`PROJECT#${id}`, 'META');
        if (!existing) {
          res.status(404).json({error: 'Movie project not found.'});
          return;
        }
        if (!(await userCanAccessProject(actor, existing.data))) {
          res.status(403).json({
            error: 'You are not assigned to this movie Production House.',
          });
          return;
        }

        const taskRecs = await db.queryByPK<ProjectTask>(
          `PROJECT#${id}`,
          'TASK#',
        );
        const s3KeysToDelete: string[] = [];
        if (existing.data.posterS3Key) {
          s3KeysToDelete.push(existing.data.posterS3Key);
        }
        for (const rec of taskRecs) {
          for (const att of rec.data.attachments || []) {
            if (att.s3Key) s3KeysToDelete.push(att.s3Key);
          }
        }
        await Promise.all([
          db.delete(`PROJECT#${id}`, 'META'),
          ...taskRecs.map((rec) => db.delete(rec.PK, rec.SK)),
          ...s3KeysToDelete.map((k) => s3Storage.deleteObject(k)),
        ]);

        res.json({deleted: true, id});
      } catch (err) {
        next(err);
      }
    },
  );

  // Add custom task to a project
  app.post(
    '/api/projects/:projectId/tasks',
    requireAuth,
    requireSectionPermission('configuration'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = req.authUser!;
        const projectId = sanitizeString(req.params.projectId, 64);
        const [projRec, teams] = await Promise.all([
          db.get<MovieProject>(`PROJECT#${projectId}`, 'META'),
          getTeamConfigs(),
        ]);
        if (!projRec) {
          res.status(404).json({error: 'Movie project not found.'});
          return;
        }
        if (!(await userCanAccessProject(actor, projRec.data))) {
          res
            .status(403)
            .json({error: 'You are not assigned to this movie project.'});
          return;
        }

        const title = sanitizeString(req.body?.title, 180);
        const code = sanitizeString(req.body?.code, 24) || 'CUS-01';
        const phase = req.body?.phase;
        const team = req.body?.team;
        const priority = req.body?.priority;
        const dueDate = sanitizeString(req.body?.dueDate, 20);
        const maxTiers =
          req.body?.maxTiers !== undefined ? Number(req.body.maxTiers) : 2;
        const assigneeId = sanitizeString(req.body?.assigneeId, 64);
        const assigneeName = sanitizeString(req.body?.assigneeName, 120);

        if (
          !title ||
          !isValidPhase(phase) ||
          !isValidTeam(team, teams) ||
          !isValidPriority(priority) ||
          !dueDate ||
          !isValidTier(maxTiers)
        ) {
          res.status(400).json({error: 'Invalid custom task fields.'});
          return;
        }

        const checklist: ChecklistSubItem[] = Array.isArray(req.body?.checklist)
          ? req.body.checklist
              .slice(0, 30)
              .map((item: unknown) => {
                const obj = item as Partial<ChecklistSubItem>;
                return {
                  id:
                    sanitizeString(obj?.id, 40) ||
                    `chk-${crypto.randomUUID().slice(0, 8)}`,
                  label: sanitizeString(obj?.label, 240),
                  required: Boolean(obj?.required),
                  completed: false,
                };
              })
              .filter((c: ChecklistSubItem) => c.label.length > 0)
          : [];

        const now = new Date().toISOString();
        const pt: ProjectTask = {
          id: `${projectId}-cus-${crypto.randomUUID().slice(0, 6)}`,
          projectId,
          code,
          title,
          phase,
          description: sanitizeString(req.body?.description, 1000),
          team,
          assigneeId: assigneeId || '',
          assigneeName: assigneeId ? assigneeName || 'Assigned' : 'Unassigned',
          dueDate,
          priority,
          status: 'Not Started',
          currentTier: 0,
          maxTiers,
          approvalChain: projRec.data.approvalHierarchy.slice(0, maxTiers),
          checklist,
          executionNotes: '',
          deliverableUrl: '',
          auditLog: [
            {
              id: `aud-${crypto.randomUUID().slice(0, 8)}`,
              timestamp: now,
              actorId: actor.id,
              actorName: actor.name,
              actorRole: actor.title,
              action: 'Created',
              note: 'Custom task configured for project.',
            },
          ],
          updatedAt: now,
        };

        await db.put({
          PK: `PROJECT#${projectId}`,
          SK: `TASK#${pt.id}`,
          entityType: 'PROJECT_TASK',
          data: pt,
          updatedAt: now,
        });

        res.status(201).json(pt);
      } catch (err) {
        next(err);
      }
    },
  );

  // Update project task configuration or execution deliverables
  app.put(
    '/api/projects/:projectId/tasks/:taskId',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = req.authUser!;
        const projectId = sanitizeString(req.params.projectId, 64);
        const taskId = sanitizeString(req.params.taskId, 80);
        const [existing, projRec, teams, accessRoles] = await Promise.all([
          db.get<ProjectTask>(`PROJECT#${projectId}`, `TASK#${taskId}`),
          db.get<MovieProject>(`PROJECT#${projectId}`, 'META'),
          getTeamConfigs(),
          getAccessRoleConfigs(),
        ]);
        if (!existing || !projRec) {
          res.status(404).json({error: 'Project task not found.'});
          return;
        }
        if (!(await userCanAccessProject(actor, projRec.data))) {
          res
            .status(403)
            .json({error: 'You are not assigned to this movie project.'});
          return;
        }

        const prev = existing.data;
        const isManager =
          actor.roleType === 'Admin' ||
          canAccessSection(actor.roleType, 'configuration', accessRoles);
        const isAssignee = prev.assigneeId === actor.id;

        if (!isManager && !isAssignee) {
          res.status(403).json({
            error: 'Only managers or the assigned executor can update this task.',
          });
          return;
        }

        const team = isManager ? req.body?.team ?? prev.team : prev.team;
        const priority = isManager
          ? req.body?.priority ?? prev.priority
          : prev.priority;
        const phase = isManager ? req.body?.phase ?? prev.phase : prev.phase;
        const maxTiers = isManager
          ? Number(req.body?.maxTiers ?? prev.maxTiers)
          : prev.maxTiers;
        const deliverableUrl =
          typeof req.body?.deliverableUrl === 'string'
            ? sanitizeString(req.body.deliverableUrl, 500)
            : prev.deliverableUrl;

        if (
          !isValidTeam(team, teams) ||
          !isValidPriority(priority) ||
          !isValidPhase(phase) ||
          !isValidTier(maxTiers) ||
          !isValidHttpUrl(deliverableUrl)
        ) {
          res.status(400).json({
            error:
              'Invalid task fields or deliverable URL (must start with http:// or https://).',
          });
          return;
        }

        const checklist: ChecklistSubItem[] = Array.isArray(req.body?.checklist)
          ? req.body.checklist.slice(0, 30).map((item: unknown) => {
              const obj = item as Partial<ChecklistSubItem>;
              return {
                id:
                  sanitizeString(obj?.id, 40) ||
                  `chk-${crypto.randomUUID().slice(0, 8)}`,
                label: sanitizeString(obj?.label, 240),
                required: Boolean(obj?.required),
                completed: Boolean(obj?.completed),
                completedBy: obj?.completedBy,
                completedAt: obj?.completedAt,
              };
            })
          : prev.checklist;

        const now = new Date().toISOString();
        const updated: ProjectTask = {
          ...prev,
          title: isManager
            ? sanitizeString(req.body?.title, 180) || prev.title
            : prev.title,
          description:
            isManager && typeof req.body?.description === 'string'
              ? sanitizeString(req.body.description, 1000)
              : prev.description,
          phase,
          team,
          priority,
          assigneeId:
            isManager && typeof req.body?.assigneeId === 'string'
              ? sanitizeString(req.body.assigneeId, 64)
              : prev.assigneeId,
          assigneeName:
            isManager && typeof req.body?.assigneeName === 'string'
              ? sanitizeString(req.body.assigneeName, 120) || 'Unassigned'
              : prev.assigneeName,
          dueDate: isManager
            ? sanitizeString(req.body?.dueDate, 20) || prev.dueDate
            : prev.dueDate,
          maxTiers,
          approvalChain:
            isManager && Array.isArray(req.body?.approvalChain)
              ? req.body.approvalChain.slice(0, maxTiers)
              : prev.approvalChain.slice(0, maxTiers),
          checklist,
          executionNotes:
            typeof req.body?.executionNotes === 'string'
              ? sanitizeString(req.body.executionNotes, 2000)
              : prev.executionNotes,
          deliverableUrl,
          updatedAt: now,
        };

        await db.put({
          PK: `PROJECT#${projectId}`,
          SK: `TASK#${taskId}`,
          entityType: 'PROJECT_TASK',
          data: updated,
          updatedAt: now,
        });

        res.json(await hydrateTask(updated));
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/projects/:projectId/tasks/:taskId',
    requireAuth,
    requireSectionPermission('configuration'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = req.authUser!;
        const projectId = sanitizeString(req.params.projectId, 64);
        const taskId = sanitizeString(req.params.taskId, 80);
        const projRec = await db.get<MovieProject>(
          `PROJECT#${projectId}`,
          'META',
        );
        if (projRec && !(await userCanAccessProject(actor, projRec.data))) {
          res
            .status(403)
            .json({error: 'You are not assigned to this movie project.'});
          return;
        }
        await db.delete(`PROJECT#${projectId}`, `TASK#${taskId}`);
        res.json({deleted: true, id: taskId});
      } catch (err) {
        next(err);
      }
    },
  );

  // Hierarchical workflow transition endpoint
  app.post(
    '/api/projects/:projectId/tasks/:taskId/transition',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = req.authUser!;
        const projectId = sanitizeString(req.params.projectId, 64);
        const taskId = sanitizeString(req.params.taskId, 80);
        const action = sanitizeString(req.body?.action, 32);
        const note = sanitizeString(req.body?.note, 1000);

        const [existing, projRec, accessRoles] = await Promise.all([
          db.get<ProjectTask>(`PROJECT#${projectId}`, `TASK#${taskId}`),
          db.get<MovieProject>(`PROJECT#${projectId}`, 'META'),
          getAccessRoleConfigs(),
        ]);
        if (!existing || !projRec) {
          res.status(404).json({error: 'Project task not found.'});
          return;
        }
        if (!(await userCanAccessProject(actor, projRec.data))) {
          res
            .status(403)
            .json({error: 'You are not assigned to this movie project.'});
          return;
        }

        const task = existing.data;
        const now = new Date().toISOString();
        let nextStatus: WorkflowStatus = task.status;
        let nextTier = task.currentTier;
        let auditEntry: ApprovalAuditEntry;

        const canExecuteTask =
          actor.roleType === 'Admin' ||
          (Boolean(task.assigneeId) && task.assigneeId === actor.id);

        if (action === 'start') {
          if (!canExecuteTask) {
            res.status(403).json({
              error:
                'Only the assigned user (or an Admin) can start this task.',
            });
            return;
          }
          if (
            task.status !== 'Not Started' &&
            task.status !== 'Revision Requested'
          ) {
            res
              .status(400)
              .json({error: 'Task cannot be started from current state.'});
            return;
          }
          nextStatus = 'In Execution';
          nextTier = 0;
          auditEntry = {
            id: `aud-${crypto.randomUUID().slice(0, 8)}`,
            timestamp: now,
            actorId: actor.id,
            actorName: actor.name,
            actorRole: actor.title,
            action: 'Started',
            note: note || 'Execution started.',
          };
        } else if (action === 'submit' || action === 'complete') {
          if (!canExecuteTask) {
            res.status(403).json({
              error:
                'Only the assigned user (or an Admin) can submit or complete this task.',
            });
            return;
          }
          if (action === 'complete' && task.maxTiers > 0) {
            res.status(400).json({
              error: 'Tasks with approval tiers must be submitted for review.',
            });
            return;
          }
          if (
            task.status !== 'Not Started' &&
            task.status !== 'In Execution' &&
            task.status !== 'Revision Requested'
          ) {
            res
              .status(400)
              .json({error: 'Task is already in review, approved, or completed.'});
            return;
          }

          const incompleteRequired = task.checklist.filter(
            (c) => c.required && !c.completed,
          );
          if (incompleteRequired.length > 0) {
            res.status(400).json({
              error: `Complete all required checklist deliverables before finishing (${incompleteRequired.length} remaining).`,
            });
            return;
          }

          if (task.maxTiers === 0) {
            nextTier = 0;
            nextStatus = 'Completed';
            auditEntry = {
              id: `aud-${crypto.randomUUID().slice(0, 8)}`,
              timestamp: now,
              actorId: actor.id,
              actorName: actor.name,
              actorRole: actor.title,
              action: 'Completed',
              note: note || 'Task completed directly (0-Tier, no approval required).',
              tier: 0,
            };
          } else {
            nextTier = 1;
            nextStatus = statusForTier(1);
            auditEntry = {
              id: `aud-${crypto.randomUUID().slice(0, 8)}`,
              timestamp: now,
              actorId: actor.id,
              actorName: actor.name,
              actorRole: actor.title,
              action: 'Submitted',
              note: note || 'Submitted deliverables for L1 review.',
              tier: 1,
            };
          }
        } else if (action === 'approve') {
          if (
            task.status !== 'Pending L1 Review' &&
            task.status !== 'Pending L2 Review' &&
            task.status !== 'Pending L3 Sign-Off'
          ) {
            res.status(400).json({error: 'Task is not awaiting approval.'});
            return;
          }

          if (!canApproveTier(actor, task, task.currentTier, accessRoles)) {
            res.status(403).json({
              error: `Your current role (${actor.name} · ${actor.roleType}) is not authorized to approve Tier ${task.currentTier}.`,
            });
            return;
          }

          if (task.currentTier >= task.maxTiers) {
            nextStatus = 'Approved';
            nextTier = task.maxTiers;
            auditEntry = {
              id: `aud-${crypto.randomUUID().slice(0, 8)}`,
              timestamp: now,
              actorId: actor.id,
              actorName: actor.name,
              actorRole: actor.title,
              action: 'Final Approved',
              note: note || `Final Tier ${task.currentTier} approval granted.`,
              tier: task.currentTier,
            };
          } else {
            nextTier = task.currentTier + 1;
            nextStatus = statusForTier(nextTier);
            auditEntry = {
              id: `aud-${crypto.randomUUID().slice(0, 8)}`,
              timestamp: now,
              actorId: actor.id,
              actorName: actor.name,
              actorRole: actor.title,
              action: 'Approved Tier',
              note:
                note ||
                `Approved Tier ${task.currentTier}. Advancing to Tier ${nextTier}.`,
              tier: task.currentTier,
            };
          }
        } else if (action === 'request_revision') {
          if (
            task.status !== 'Pending L1 Review' &&
            task.status !== 'Pending L2 Review' &&
            task.status !== 'Pending L3 Sign-Off'
          ) {
            res
              .status(400)
              .json({error: 'Task is not currently under review.'});
            return;
          }

          if (!canApproveTier(actor, task, task.currentTier, accessRoles)) {
            res.status(403).json({
              error: `Your current role (${actor.name} · ${actor.roleType}) is not authorized to review Tier ${task.currentTier}.`,
            });
            return;
          }

          if (!note) {
            res.status(400).json({
              error: 'Please provide revision feedback before returning a task.',
            });
            return;
          }

          nextStatus = 'Revision Requested';
          auditEntry = {
            id: `aud-${crypto.randomUUID().slice(0, 8)}`,
            timestamp: now,
            actorId: actor.id,
            actorName: actor.name,
            actorRole: actor.title,
            action: 'Revision Requested',
            note,
            tier: task.currentTier,
          };
        } else {
          res.status(400).json({error: 'Unknown transition action.'});
          return;
        }

        const updated: ProjectTask = {
          ...task,
          status: nextStatus,
          currentTier: nextTier,
          auditLog: [...task.auditLog, auditEntry],
          updatedAt: now,
        };

        await db.put({
          PK: `PROJECT#${projectId}`,
          SK: `TASK#${taskId}`,
          entityType: 'PROJECT_TASK',
          data: updated,
          updatedAt: now,
        });

        res.json(await hydrateTask(updated));
      } catch (err) {
        next(err);
      }
    },
  );

  // S3 Upload: Review File or Voice Note attachment in Approval Queue (Bucket: movie-promotion)
  app.post(
    '/api/projects/:projectId/tasks/:taskId/attachments',
    requireAuth,
    rawAttachmentUploadParser,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = req.authUser!;
        const projectId = sanitizeString(req.params.projectId, 64);
        const taskId = sanitizeString(req.params.taskId, 80);

        const [existing, projRec, accessRoles] = await Promise.all([
          db.get<ProjectTask>(`PROJECT#${projectId}`, `TASK#${taskId}`),
          db.get<MovieProject>(`PROJECT#${projectId}`, 'META'),
          getAccessRoleConfigs(),
        ]);
        if (!existing || !projRec) {
          res.status(404).json({error: 'Project task not found.'});
          return;
        }
        if (!(await userCanAccessProject(actor, projRec.data))) {
          res
            .status(403)
            .json({error: 'You are not assigned to this movie project.'});
          return;
        }

        const task = existing.data;
        const canUploadAttachment =
          actor.roleType === 'Admin' ||
          canAccessSection(actor.roleType, 'approvals', accessRoles) ||
          (Boolean(task.assigneeId) && task.assigneeId === actor.id);
        if (!canUploadAttachment) {
          res.status(403).json({
            error:
              'You do not have permission to attach files or voice notes to this task.',
          });
          return;
        }

        const rawKind = sanitizeString(req.header('x-attachment-kind'), 24);
        const kind: 'file' | 'voice_note' =
          rawKind === 'voice_note' ? 'voice_note' : 'file';
        const contentTypeHeader = sanitizeString(
          req.header('x-content-type'),
          120,
        );
        const rawFileName = sanitizeString(req.header('x-file-name'), 120);
        const durationRaw = Number(req.header('x-duration-sec'));
        const durationSec =
          Number.isFinite(durationRaw) && durationRaw > 0 && durationRaw <= 3600
            ? Math.round(durationRaw)
            : undefined;

        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

        let validated: {mimeType: string; safeFileName: string};
        try {
          validated = s3Storage.validateTaskAttachment(
            kind,
            buffer,
            contentTypeHeader,
            rawFileName,
          );
        } catch (valErr) {
          res.status(400).json({error: (valErr as Error).message});
          return;
        }

        const folder = kind === 'voice_note' ? 'voice' : 'files';
        const s3Key = `approvals/${projectId}/${taskId}/${folder}/${crypto.randomUUID().slice(0, 12)}-${validated.safeFileName}`;

        try {
          await s3Storage.uploadObject({
            key: s3Key,
            body: buffer,
            contentType: validated.mimeType,
            originalFileName: validated.safeFileName,
          });
        } catch (s3Err) {
          res.status(502).json({
            error: `S3 upload failed (${s3Storage.getInfo().bucketName}): ${(s3Err as Error).message}`,
          });
          return;
        }

        const now = new Date().toISOString();
        const attachment: TaskAttachment = {
          id: `att-${crypto.randomUUID().slice(0, 10)}`,
          kind,
          fileName: validated.safeFileName,
          mimeType: validated.mimeType,
          sizeBytes: buffer.length,
          s3Key,
          ...(durationSec !== undefined ? {durationSec} : {}),
          uploadedById: actor.id,
          uploadedByName: actor.name,
          uploadedAt: now,
        };

        const auditEntry: ApprovalAuditEntry = {
          id: `aud-${crypto.randomUUID().slice(0, 8)}`,
          timestamp: now,
          actorId: actor.id,
          actorName: actor.name,
          actorRole: actor.title,
          action: kind === 'voice_note' ? 'Attached Voice Note' : 'Attached File',
          note:
            kind === 'voice_note'
              ? `Voice note uploaded to S3 (${validated.safeFileName}${durationSec ? ` · ${durationSec}s` : ''})`
              : `Review file uploaded to S3 (${validated.safeFileName})`,
          ...(task.currentTier > 0 ? {tier: task.currentTier} : {}),
        };

        const updated: ProjectTask = {
          ...task,
          attachments: [...(task.attachments || []), attachment],
          auditLog: [...task.auditLog, auditEntry],
          updatedAt: now,
        };

        await db.put({
          PK: `PROJECT#${projectId}`,
          SK: `TASK#${taskId}`,
          entityType: 'PROJECT_TASK',
          data: updated,
          updatedAt: now,
        });

        res.status(201).json(await hydrateTask(updated));
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/projects/:projectId/tasks/:taskId/attachments/:attachmentId',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = req.authUser!;
        const projectId = sanitizeString(req.params.projectId, 64);
        const taskId = sanitizeString(req.params.taskId, 80);
        const attachmentId = sanitizeString(req.params.attachmentId, 64);

        const [existing, projRec, accessRoles] = await Promise.all([
          db.get<ProjectTask>(`PROJECT#${projectId}`, `TASK#${taskId}`),
          db.get<MovieProject>(`PROJECT#${projectId}`, 'META'),
          getAccessRoleConfigs(),
        ]);
        if (!existing || !projRec) {
          res.status(404).json({error: 'Project task not found.'});
          return;
        }
        if (!(await userCanAccessProject(actor, projRec.data))) {
          res
            .status(403)
            .json({error: 'You are not assigned to this movie project.'});
          return;
        }

        const task = existing.data;
        const target = (task.attachments || []).find(
          (a) => a.id === attachmentId,
        );
        if (!target) {
          res.status(404).json({error: 'Attachment not found.'});
          return;
        }

        const canDelete =
          actor.roleType === 'Admin' ||
          target.uploadedById === actor.id ||
          canAccessSection(actor.roleType, 'approvals', accessRoles);
        if (!canDelete) {
          res.status(403).json({
            error: 'You do not have permission to delete this attachment.',
          });
          return;
        }

        await s3Storage.deleteObject(target.s3Key);
        const now = new Date().toISOString();
        const updated: ProjectTask = {
          ...task,
          attachments: (task.attachments || []).filter(
            (a) => a.id !== attachmentId,
          ),
          updatedAt: now,
        };

        await db.put({
          PK: `PROJECT#${projectId}`,
          SK: `TASK#${taskId}`,
          entityType: 'PROJECT_TASK',
          data: updated,
          updatedAt: now,
        });

        res.json(await hydrateTask(updated));
      } catch (err) {
        next(err);
      }
    },
  );

  // Apply project hierarchy across all tasks in a project
  app.post(
    '/api/projects/:projectId/apply-hierarchy',
    requireAuth,
    requireSectionPermission('configuration'),
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const actor = req.authUser!;
        const projectId = sanitizeString(req.params.projectId, 64);
        const projRec = await db.get<MovieProject>(
          `PROJECT#${projectId}`,
          'META',
        );
        if (!projRec) {
          res.status(404).json({error: 'Project not found.'});
          return;
        }
        if (!(await userCanAccessProject(actor, projRec.data))) {
          res
            .status(403)
            .json({error: 'You are not assigned to this movie project.'});
          return;
        }

        const taskRecs = await db.queryByPK<ProjectTask>(
          `PROJECT#${projectId}`,
          'TASK#',
        );
        const now = new Date().toISOString();
        const updatedTasks: ProjectTask[] = [];
        for (const rec of taskRecs) {
          const t = rec.data;
          const updated: ProjectTask = {
            ...t,
            approvalChain: projRec.data.approvalHierarchy.slice(0, t.maxTiers),
            updatedAt: now,
          };
          await db.put({
            PK: rec.PK,
            SK: rec.SK,
            entityType: 'PROJECT_TASK',
            data: updated,
            updatedAt: now,
          });
          updatedTasks.push(updated);
        }

        const hydrated = await Promise.all(
          updatedTasks.map((t) => hydrateTask(t)),
        );
        res.json(hydrated);
      } catch (err) {
        next(err);
      }
    },
  );

  // Vite dev middleware or static dist serving
  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distCandidates = [
      typeof __dirname !== 'undefined' ? path.resolve(__dirname, 'dist') : '',
      path.resolve(process.cwd(), 'dist'),
    ].filter(Boolean);
    const distDir =
      distCandidates.find((dir) =>
        fs.existsSync(path.join(dir, 'index.html')),
      ) || path.resolve(process.cwd(), 'dist');

    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.use(
    (err: Error, _req: Request, res: Response, _next: NextFunction) => {
      console.error('Server error:', err);
      res.status(500).json({error: 'Internal server error.'});
    },
  );

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `iHorse Pictures Movie Promotion System running on http://0.0.0.0:${PORT} (${db.getStorageInfo().mode})`,
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
