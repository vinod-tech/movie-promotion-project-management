import {
  AccessRoleConfig,
  addDaysToIsoDate,
  ApprovalStepConfig,
  MasterTask,
  MovieProject,
  ProjectTask,
  ROLE_ALLOWED_SECTIONS,
  TeamConfig,
  TeamMember,
} from '../shared/types.ts';
import {db} from './dynamodb.ts';

export const SEED_TEAMS: TeamConfig[] = [
  {
    id: 'team-ihorse',
    name: 'iHorse',
    description: 'Internal theatrical marketing, creative, PR, and digital team',
    isSystem: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'team-production',
    name: 'Production',
    description: 'Partner film production house, filmmakers, and talent unit',
    isSystem: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export const SEED_ACCESS_ROLES: AccessRoleConfig[] = [
  {
    id: 'role-admin',
    name: 'Admin',
    allowedSections: [...ROLE_ALLOWED_SECTIONS.Admin],
    approvalTierLimit: 3,
    isSystem: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'role-exec-approver',
    name: 'Executive Approver',
    allowedSections: [...ROLE_ALLOWED_SECTIONS['Executive Approver']],
    approvalTierLimit: 3,
    isSystem: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'role-creative-director',
    name: 'Creative Director',
    allowedSections: [...ROLE_ALLOWED_SECTIONS['Creative Director']],
    approvalTierLimit: 2,
    isSystem: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'role-team-lead',
    name: 'Team Lead',
    allowedSections: [...ROLE_ALLOWED_SECTIONS['Team Lead']],
    approvalTierLimit: 1,
    isSystem: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'role-executor',
    name: 'Executor',
    allowedSections: [...ROLE_ALLOWED_SECTIONS.Executor],
    approvalTierLimit: 0,
    isSystem: false,
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export const SEED_TEAM_MEMBERS: TeamMember[] = [
  {
    id: 'mem-ih-admin',
    name: 'Devika Menon',
    title: 'Head of Promotion Operations (Admin)',
    org: 'iHorse',
    roleType: 'Admin',
    email: 'admin@ihorsepictures.com',
    assignedProductionHouses: [
      'Horizon Films & iHorse Originals',
      'Calcutta Frame Collective',
      'Apex Garage Pictures',
    ],
  },
  {
    id: 'mem-ih-exec',
    name: 'Meera Nair',
    title: 'VP, Theatrical Marketing',
    org: 'iHorse',
    roleType: 'Creative Director',
    email: 'meera.nair@ihorsepictures.com',
    avatarUrl: '/src/assets/images/avatar_ihorse_director_1796231135898.jpg',
    assignedProductionHouses: [
      'Horizon Films & iHorse Originals',
      'Calcutta Frame Collective',
    ],
  },
  {
    id: 'mem-ih-lead',
    name: 'Arjun Deshmukh',
    title: 'Campaign Lead',
    org: 'iHorse',
    roleType: 'Team Lead',
    email: 'arjun.d@ihorsepictures.com',
    assignedProductionHouses: [
      'Horizon Films & iHorse Originals',
      'Calcutta Frame Collective',
    ],
  },
  {
    id: 'mem-ih-social',
    name: 'Sana Kapoor',
    title: 'Digital & Social Strategist',
    org: 'iHorse',
    roleType: 'Executor',
    email: 'sana.kapoor@ihorsepictures.com',
    assignedProductionHouses: [
      'Horizon Films & iHorse Originals',
      'Apex Garage Pictures',
    ],
  },
  {
    id: 'mem-ih-pr',
    name: 'Rohan Malhotra',
    title: 'Publicity & Press Manager',
    org: 'iHorse',
    roleType: 'Executor',
    email: 'rohan.m@ihorsepictures.com',
    assignedProductionHouses: [
      'Horizon Films & iHorse Originals',
      'Calcutta Frame Collective',
    ],
  },
  {
    id: 'mem-prod-exec',
    name: 'Elena Vance',
    title: 'Executive Producer',
    org: 'Production',
    roleType: 'Executive Approver',
    email: 'elena.vance@horizonfilms.studio',
    avatarUrl: '/src/assets/images/avatar_studio_producer_1796231135521.jpg',
    assignedProductionHouses: [
      'Horizon Films & iHorse Originals',
      'Calcutta Frame Collective',
    ],
  },
  {
    id: 'mem-prod-line',
    name: 'Vikram Sethi',
    title: 'Line Producer & EPK Unit',
    org: 'Production',
    roleType: 'Team Lead',
    email: 'vikram.sethi@horizonfilms.studio',
    assignedProductionHouses: [
      'Horizon Films & iHorse Originals',
      'Apex Garage Pictures',
    ],
  },
  {
    id: 'mem-prod-talent',
    name: 'Clara Lin',
    title: 'Talent & Unit Coordinator',
    org: 'Production',
    roleType: 'Executor',
    email: 'clara.lin@horizonfilms.studio',
    assignedProductionHouses: [
      'Horizon Films & iHorse Originals',
      'Calcutta Frame Collective',
    ],
  },
];

const DEFAULT_CHAIN: ApprovalStepConfig[] = [
  {
    tier: 1,
    roleLabel: 'Campaign / Unit Lead',
    org: 'iHorse',
    approverId: 'mem-ih-lead',
    approverName: 'Arjun Deshmukh',
  },
  {
    tier: 2,
    roleLabel: 'iHorse Creative Director',
    org: 'iHorse',
    approverId: 'mem-ih-exec',
    approverName: 'Meera Nair',
  },
  {
    tier: 3,
    roleLabel: 'Production Executive Sign-Off',
    org: 'Production',
    approverId: 'mem-prod-exec',
    approverName: 'Elena Vance',
  },
];

export const SEED_MASTER_TASKS: MasterTask[] = [
  {
    id: 'mt-01',
    code: 'PRE-101',
    title: 'Campaign Positioning & Key Messaging Bible',
    phase: 'Pre-Release & Teaser',
    description:
      'Establish target audience segments, logline hierarchy, title treatment guidelines, and regional positioning notes.',
    defaultTeam: 'iHorse',
    defaultOffsetDays: -110,
    priority: 'Critical',
    approvalTiers: 3,
    defaultApprovers: DEFAULT_CHAIN,
    checklist: [
      {id: 'c-1', label: 'Audience segmentation deck finalized', required: true},
      {id: 'c-2', label: 'Legal billing block & credit order verified', required: true},
      {id: 'c-3', label: 'Tagline localization options reviewed', required: false},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-02',
    code: 'PRE-102',
    title: 'Unit Still Photography & BTS Package Delivery',
    phase: 'Pre-Release & Teaser',
    description:
      'Production unit delivers color-graded hero stills, portrait gallery, and behind-the-scenes B-roll reels.',
    defaultTeam: 'Production',
    defaultOffsetDays: -95,
    priority: 'High',
    approvalTiers: 2,
    defaultApprovers: DEFAULT_CHAIN.slice(0, 2),
    checklist: [
      {id: 'c-4', label: 'Minimum 40 RAW + graded hero stills uploaded', required: true},
      {id: 'c-5', label: 'Talent image-kill approvals signed off', required: true},
      {id: 'c-6', label: 'BTS assembly reel (15 min) with timecode log', required: true},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-03',
    code: 'PRE-103',
    title: 'First-Look Motion Poster & Announcement Teaser',
    phase: 'Pre-Release & Teaser',
    description:
      'Create 15-second vertical and widescreen announcement asset for trade press and studio social launch.',
    defaultTeam: 'iHorse',
    defaultOffsetDays: -85,
    priority: 'High',
    approvalTiers: 3,
    defaultApprovers: DEFAULT_CHAIN,
    checklist: [
      {id: 'c-7', label: '16:9 and 9:16 motion masters exported', required: true},
      {id: 'c-8', label: 'Sound mix leveled to -14 LUFS social spec', required: true},
      {id: 'c-9', label: 'Press release quote approved by Director', required: false},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-04',
    code: 'TRL-201',
    title: 'Theatrical Trailer Cutdown & MPAA / Censor Clearance',
    phase: 'Trailer & Key Art',
    description:
      'Edit primary 2m15s theatrical trailer, secure censor green-band card, and deliver DCP trailer package.',
    defaultTeam: 'iHorse',
    defaultOffsetDays: -65,
    priority: 'Critical',
    approvalTiers: 3,
    defaultApprovers: DEFAULT_CHAIN,
    checklist: [
      {id: 'c-10', label: 'Picture lock & 5.1 theatrical mix complete', required: true},
      {id: 'c-11', label: 'Music licensing & cue sheet cleared', required: true},
      {id: 'c-12', label: 'DCP encryption & exhibitor delivery confirmed', required: true},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-05',
    code: 'TRL-202',
    title: 'Main Theatrical One-Sheet & OOH Billboard Key Art',
    phase: 'Trailer & Key Art',
    description:
      'Design hero theatrical one-sheet, IMAX/PLF variant, and transit/billboard mechanicals.',
    defaultTeam: 'iHorse',
    defaultOffsetDays: -58,
    priority: 'Critical',
    approvalTiers: 3,
    defaultApprovers: DEFAULT_CHAIN,
    checklist: [
      {id: 'c-13', label: '27x40 theatrical print mechanicals verified', required: true},
      {id: 'c-14', label: 'Billing block legal font size compliance checked', required: true},
      {id: 'c-15', label: 'Digital ticketing partner crop kit exported', required: false},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-06',
    code: 'TRL-203',
    title: 'Character Featurettes & Director Commentary Cut',
    phase: 'Trailer & Key Art',
    description:
      'Assemble two 90-second cast and filmmaker featurettes utilizing production EPK interviews.',
    defaultTeam: 'Production',
    defaultOffsetDays: -45,
    priority: 'Standard',
    approvalTiers: 2,
    defaultApprovers: DEFAULT_CHAIN.slice(0, 2),
    checklist: [
      {id: 'c-16', label: 'Clip clearance from post-production house', required: true},
      {id: 'c-17', label: 'Subtitles and closed captions (.SRT) attached', required: true},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-07',
    code: 'PRS-301',
    title: 'International Press Kit & Production Notes',
    phase: 'Press & Junket',
    description:
      'Compile full cast bios, director Q&A, technical production notes, and high-res press portal pack.',
    defaultTeam: 'Production',
    defaultOffsetDays: -40,
    priority: 'High',
    approvalTiers: 2,
    defaultApprovers: DEFAULT_CHAIN.slice(0, 2),
    checklist: [
      {id: 'c-18', label: 'Cast & crew filmographies fact-checked', required: true},
      {id: 'c-19', label: 'Press portal download links tested', required: true},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-08',
    code: 'PRS-302',
    title: 'Principal Cast Press Junket & Media Schedule',
    phase: 'Press & Junket',
    description:
      'Coordinate two-day press junket, broadcast satellite tour, and print roundtable slots.',
    defaultTeam: 'iHorse',
    defaultOffsetDays: -21,
    priority: 'Critical',
    approvalTiers: 3,
    defaultApprovers: DEFAULT_CHAIN,
    checklist: [
      {id: 'c-20', label: 'Talent availability & glam/travel locked', required: true},
      {id: 'c-21', label: 'Embargo dates communicated to all outlets', required: true},
      {id: 'c-22', label: 'Step-and-repeat backdrop artwork installed', required: false},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-09',
    code: 'DIG-401',
    title: 'Paid Social Flighting & Creator Seeding Brief',
    phase: 'Digital & Social',
    description:
      'Launch awareness and ticket-intent paid media flights across YouTube, Instagram, and TikTok.',
    defaultTeam: 'iHorse',
    defaultOffsetDays: -28,
    priority: 'High',
    approvalTiers: 2,
    defaultApprovers: DEFAULT_CHAIN.slice(0, 2),
    checklist: [
      {id: 'c-23', label: 'UTM tracking & ticketing pixel verified', required: true},
      {id: 'c-24', label: '12 vertical cutdowns sized and captioned', required: true},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-10',
    code: 'DIG-402',
    title: 'Talent Social Takeover & Countdown Reels',
    phase: 'Digital & Social',
    description:
      'Deliver pre-cleared social assets directly to lead talent reps for T-7 day countdown posting.',
    defaultTeam: 'Production',
    defaultOffsetDays: -10,
    priority: 'High',
    approvalTiers: 2,
    defaultApprovers: DEFAULT_CHAIN.slice(0, 2),
    checklist: [
      {id: 'c-25', label: 'Talent copy & tag handles confirmed', required: true},
      {id: 'c-26', label: 'Regional ticketing link shorteners generated', required: true},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-11',
    code: 'PRM-501',
    title: 'Red Carpet World Premiere & Screening Logistics',
    phase: 'Premiere & Theatrical',
    description:
      'Manage venue buyout, VIP guest list, red carpet press line, and post-screening Q&A.',
    defaultTeam: 'iHorse',
    defaultOffsetDays: -4,
    priority: 'Critical',
    approvalTiers: 3,
    defaultApprovers: DEFAULT_CHAIN,
    checklist: [
      {id: 'c-27', label: 'KDM security keys delivered to premiere theater', required: true},
      {id: 'c-28', label: 'Press credential check-in roster locked', required: true},
      {id: 'c-29', label: 'Security & talent arrival run-of-show signed', required: true},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-12',
    code: 'PRM-502',
    title: 'Opening Weekend Exhibitor Standees & Lobby Audio',
    phase: 'Premiere & Theatrical',
    description:
      'Confirm multiplex lobby standees, digital foyer screens, and exhibitor promotional tie-ins are live.',
    defaultTeam: 'iHorse',
    defaultOffsetDays: -2,
    priority: 'Standard',
    approvalTiers: 1,
    defaultApprovers: DEFAULT_CHAIN.slice(0, 1),
    checklist: [
      {id: 'c-30', label: 'Top 50 circuit foyer audit photos logged', required: true},
      {id: 'c-31', label: 'Concession combo co-promo verified', required: false},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-13',
    code: 'PST-601',
    title: 'Review Quote TV & Social Acclaim Spots',
    phase: 'Post-Release & Awards',
    description:
      'Cut 15s and 30s acclaim spots featuring verified critic pull-quotes for Week 2 holdover momentum.',
    defaultTeam: 'iHorse',
    defaultOffsetDays: 5,
    priority: 'High',
    approvalTiers: 2,
    defaultApprovers: DEFAULT_CHAIN.slice(0, 2),
    checklist: [
      {id: 'c-32', label: 'Critic quote permissions & outlet credits cleared', required: true},
      {id: 'c-33', label: 'Now Playing end-slate updated', required: true},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'mt-14',
    code: 'PST-602',
    title: 'FYC & Guild Screening Campaign Package',
    phase: 'Post-Release & Awards',
    description:
      'Prepare digital screener watermarks, screenplay PDF, and Q&A calendar for awards consideration.',
    defaultTeam: 'Production',
    defaultOffsetDays: 21,
    priority: 'Standard',
    approvalTiers: 3,
    defaultApprovers: DEFAULT_CHAIN,
    checklist: [
      {id: 'c-34', label: 'Guild-compliant screenplay PDF formatted', required: true},
      {id: 'c-35', label: 'Encrypted screener portal tested', required: true},
    ],
    active: true,
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
];

export const SEED_PROJECTS: MovieProject[] = [
  {
    id: 'proj-obsidian',
    code: 'IHP-2026-01',
    title: 'The Obsidian Horizon',
    director: 'Siddharth Rao',
    productionHouse: 'Horizon Films & iHorse Originals',
    genre: 'Sci-Fi Thriller',
    releaseDate: '2027-01-15',
    territory: 'Global Theatrical (NA / EMEA / APAC)',
    budgetTier: 'Tentpole',
    status: 'Active Campaign',
    posterUrl: '/src/assets/images/poster_obsidian_horizon_1796231133411.jpg',
    synopsis:
      'A deep-ocean acoustic surveyor uncovers an ancient monolithic signal off the North Atlantic volcanic shelf.',
    approvalHierarchy: DEFAULT_CHAIN,
    teamMemberIds: SEED_TEAM_MEMBERS.map((m) => m.id),
    createdAt: '2026-10-01T09:00:00.000Z',
    updatedAt: '2026-12-01T14:20:00.000Z',
  },
  {
    id: 'proj-monsoon',
    code: 'IHP-2026-02',
    title: 'Monsoon Letters',
    director: 'Ananya Chatterjee',
    productionHouse: 'Calcutta Frame Collective',
    genre: 'Period Drama',
    releaseDate: '2026-12-18',
    territory: 'India & Diaspora Circuits',
    budgetTier: 'Prestige Indie',
    status: 'Release Week',
    posterUrl: '/src/assets/images/poster_monsoon_letters_1796231134840.jpg',
    synopsis:
      'Two strangers exchange unsent letters left inside a mountain railway compartment during the 1974 monsoon.',
    approvalHierarchy: DEFAULT_CHAIN,
    teamMemberIds: ['mem-ih-exec', 'mem-ih-lead', 'mem-ih-pr', 'mem-prod-exec', 'mem-prod-talent'],
    createdAt: '2026-09-12T08:00:00.000Z',
    updatedAt: '2026-12-02T08:00:00.000Z',
  },
  {
    id: 'proj-velocity',
    code: 'IHP-2027-03',
    title: 'Velocity 94',
    director: 'Marcus Lindqvist',
    productionHouse: 'Apex Garage Pictures',
    genre: 'Sports Documentary',
    releaseDate: '2027-03-05',
    territory: 'North America & UK IMAX',
    budgetTier: 'Mid-Budget',
    status: 'Onboarding',
    posterUrl: '/src/assets/images/poster_velocity_ninetyfour_1796231134786.jpg',
    synopsis:
      'Archival 35mm chronicle of an underdog privateer engineering team pursuing endurance racing glory in 1994.',
    approvalHierarchy: DEFAULT_CHAIN,
    teamMemberIds: ['mem-ih-exec', 'mem-ih-lead', 'mem-ih-social', 'mem-prod-line', 'mem-prod-exec'],
    createdAt: '2026-11-20T11:30:00.000Z',
    updatedAt: '2026-11-30T16:10:00.000Z',
  },
];

function instantiateSeedTask(
  project: MovieProject,
  mt: MasterTask,
  overrides: Partial<ProjectTask>,
): ProjectTask {
  return {
    id: `${project.id}-${mt.id}`,
    projectId: project.id,
    masterTaskId: mt.id,
    code: mt.code,
    title: mt.title,
    phase: mt.phase,
    description: mt.description,
    team: mt.defaultTeam,
    assigneeId:
      mt.defaultTeam === 'iHorse' ? 'mem-ih-social' : 'mem-prod-line',
    assigneeName:
      mt.defaultTeam === 'iHorse' ? 'Sana Kapoor' : 'Vikram Sethi',
    dueDate: addDaysToIsoDate(project.releaseDate, mt.defaultOffsetDays),
    priority: mt.priority,
    status: 'Not Started',
    currentTier: 0,
    maxTiers: mt.approvalTiers,
    approvalChain: mt.defaultApprovers,
    checklist: mt.checklist.map((c) => ({...c, completed: false})),
    executionNotes: '',
    deliverableUrl: '',
    auditLog: [
      {
        id: `aud-${project.id}-${mt.id}-init`,
        timestamp: project.createdAt,
        actorId: 'mem-ih-lead',
        actorName: 'Arjun Deshmukh',
        actorRole: 'Campaign Lead',
        action: 'Created',
        note: `Instantiated from Master Library (${mt.code})`,
      },
    ],
    updatedAt: project.updatedAt,
    ...overrides,
  };
}

export function buildSeedProjectTasks(): ProjectTask[] {
  const [obsidian, monsoon, velocity] = SEED_PROJECTS;
  const mtMap = Object.fromEntries(SEED_MASTER_TASKS.map((m) => [m.id, m]));

  return [
    // Obsidian Horizon (Release Jan 15, 2027)
    instantiateSeedTask(obsidian, mtMap['mt-01'], {
      assigneeId: 'mem-ih-lead',
      assigneeName: 'Arjun Deshmukh',
      status: 'Approved',
      currentTier: 3,
      checklist: mtMap['mt-01'].checklist.map((c) => ({
        ...c,
        completed: true,
        completedBy: 'Arjun Deshmukh',
        completedAt: '2026-10-12T11:00:00.000Z',
      })),
      executionNotes: 'Approved by Horizon Films legal & iHorse positioning council.',
      deliverableUrl: 'https://assets.ihorsepictures.com/obsidian/messaging-bible-v4',
      auditLog: [
        {
          id: 'aud-ob-1',
          timestamp: '2026-10-10T09:00:00.000Z',
          actorId: 'mem-ih-lead',
          actorName: 'Arjun Deshmukh',
          actorRole: 'Campaign Lead',
          action: 'Submitted',
          note: 'Messaging bible & legal credit block ready for review.',
          tier: 1,
        },
        {
          id: 'aud-ob-2',
          timestamp: '2026-10-12T15:30:00.000Z',
          actorId: 'mem-prod-exec',
          actorName: 'Elena Vance',
          actorRole: 'Executive Producer',
          action: 'Final Approved',
          note: 'Cleared for global localization.',
          tier: 3,
        },
      ],
    }),
    instantiateSeedTask(obsidian, mtMap['mt-02'], {
      assigneeId: 'mem-prod-line',
      assigneeName: 'Vikram Sethi',
      status: 'Approved',
      currentTier: 2,
      checklist: mtMap['mt-02'].checklist.map((c) => ({...c, completed: true})),
      executionNotes: '48 graded stills & 18 min BTS reel uploaded to studio vault.',
      deliverableUrl: 'https://vault.horizonfilms.studio/obsidian/unit-stills',
    }),
    instantiateSeedTask(obsidian, mtMap['mt-04'], {
      assigneeId: 'mem-ih-lead',
      assigneeName: 'Arjun Deshmukh',
      status: 'Pending L2 Review',
      currentTier: 2,
      checklist: mtMap['mt-04'].checklist.map((c) => ({...c, completed: true})),
      executionNotes: 'Theatrical Cut v7 passed L1 review; cue sheet cleared with music supervisor.',
      deliverableUrl: 'https://frame.ihorsepictures.com/obsidian-trailer-v7',
      auditLog: [
        {
          id: 'aud-ob-4-1',
          timestamp: '2026-11-28T10:15:00.000Z',
          actorId: 'mem-ih-social',
          actorName: 'Sana Kapoor',
          actorRole: 'Digital & Social Strategist',
          action: 'Submitted',
          note: 'Uploaded 5.1 DCP mix and green-band slate.',
          tier: 1,
        },
        {
          id: 'aud-ob-4-2',
          timestamp: '2026-11-29T16:45:00.000Z',
          actorId: 'mem-ih-lead',
          actorName: 'Arjun Deshmukh',
          actorRole: 'Campaign Lead',
          action: 'Approved Tier',
          note: 'L1 technical spec & loudness verified. Advancing to Creative Director.',
          tier: 1,
        },
      ],
    }),
    instantiateSeedTask(obsidian, mtMap['mt-05'], {
      assigneeId: 'mem-ih-social',
      assigneeName: 'Sana Kapoor',
      status: 'Pending L3 Sign-Off',
      currentTier: 3,
      checklist: mtMap['mt-05'].checklist.map((c) => ({...c, completed: true})),
      executionNotes: '27x40 IMAX & standard one-sheets approved by Meera Nair. Ready for Producer sign-off.',
      deliverableUrl: 'https://assets.ihorsepictures.com/obsidian/one-sheet-final',
      auditLog: [
        {
          id: 'aud-ob-5-1',
          timestamp: '2026-11-25T11:00:00.000Z',
          actorId: 'mem-ih-social',
          actorName: 'Sana Kapoor',
          actorRole: 'Digital & Social Strategist',
          action: 'Submitted',
          note: 'Key art mechanicals uploaded.',
          tier: 1,
        },
        {
          id: 'aud-ob-5-2',
          timestamp: '2026-11-30T09:20:00.000Z',
          actorId: 'mem-ih-exec',
          actorName: 'Meera Nair',
          actorRole: 'VP, Theatrical Marketing',
          action: 'Approved Tier',
          note: 'Typography & volcanic horizon lighting look theatrical. Sending to Elena for final studio lock.',
          tier: 2,
        },
      ],
    }),
    instantiateSeedTask(obsidian, mtMap['mt-07'], {
      assigneeId: 'mem-prod-talent',
      assigneeName: 'Clara Lin',
      status: 'Revision Requested',
      currentTier: 1,
      checklist: [
        {...mtMap['mt-07'].checklist[0], completed: true},
        {...mtMap['mt-07'].checklist[1], completed: false},
      ],
      executionNotes: 'Draft 2 press kit uploaded; updating cinematographer credit bio.',
      deliverableUrl: 'https://vault.horizonfilms.studio/obsidian/press-kit-v2',
      auditLog: [
        {
          id: 'aud-ob-7-1',
          timestamp: '2026-11-27T14:00:00.000Z',
          actorId: 'mem-prod-talent',
          actorName: 'Clara Lin',
          actorRole: 'Talent & Unit Coordinator',
          action: 'Submitted',
          note: 'Initial press notes submitted.',
          tier: 1,
        },
        {
          id: 'aud-ob-7-2',
          timestamp: '2026-11-28T09:30:00.000Z',
          actorId: 'mem-ih-lead',
          actorName: 'Arjun Deshmukh',
          actorRole: 'Campaign Lead',
          action: 'Revision Requested',
          note: 'Please verify press portal download links for EMEA journalists and update lead composer bio.',
          tier: 1,
        },
      ],
    }),
    instantiateSeedTask(obsidian, mtMap['mt-09'], {
      assigneeId: 'mem-ih-social',
      assigneeName: 'Sana Kapoor',
      status: 'In Execution',
      currentTier: 0,
      checklist: [
        {...mtMap['mt-09'].checklist[0], completed: true},
        {...mtMap['mt-09'].checklist[1], completed: false},
      ],
      executionNotes: 'Pixel tracking active; finalizing 4 remaining TikTok vertical edits.',
    }),
    instantiateSeedTask(obsidian, mtMap['mt-08'], {
      assigneeId: 'mem-ih-pr',
      assigneeName: 'Rohan Malhotra',
      status: 'Not Started',
      currentTier: 0,
    }),
    instantiateSeedTask(obsidian, mtMap['mt-11'], {
      assigneeId: 'mem-ih-pr',
      assigneeName: 'Rohan Malhotra',
      status: 'Not Started',
      currentTier: 0,
    }),

    // Monsoon Letters (Release Dec 18, 2026 - Release Week soon!)
    instantiateSeedTask(monsoon, mtMap['mt-01'], {
      assigneeId: 'mem-ih-lead',
      assigneeName: 'Arjun Deshmukh',
      status: 'Approved',
      currentTier: 3,
      checklist: mtMap['mt-01'].checklist.map((c) => ({...c, completed: true})),
    }),
    instantiateSeedTask(monsoon, mtMap['mt-04'], {
      assigneeId: 'mem-ih-lead',
      assigneeName: 'Arjun Deshmukh',
      status: 'Approved',
      currentTier: 3,
      checklist: mtMap['mt-04'].checklist.map((c) => ({...c, completed: true})),
    }),
    instantiateSeedTask(monsoon, mtMap['mt-05'], {
      assigneeId: 'mem-ih-social',
      assigneeName: 'Sana Kapoor',
      status: 'Approved',
      currentTier: 3,
      checklist: mtMap['mt-05'].checklist.map((c) => ({...c, completed: true})),
    }),
    instantiateSeedTask(monsoon, mtMap['mt-08'], {
      assigneeId: 'mem-ih-pr',
      assigneeName: 'Rohan Malhotra',
      status: 'Approved',
      currentTier: 3,
      checklist: mtMap['mt-08'].checklist.map((c) => ({...c, completed: true})),
    }),
    instantiateSeedTask(monsoon, mtMap['mt-10'], {
      assigneeId: 'mem-prod-talent',
      assigneeName: 'Clara Lin',
      status: 'Pending L1 Review',
      currentTier: 1,
      checklist: mtMap['mt-10'].checklist.map((c) => ({...c, completed: true})),
      executionNotes: 'Lead cast countdown reels scheduled; ticketing shorteners attached.',
      deliverableUrl: 'https://assets.ihorsepictures.com/monsoon/countdown-reels',
      auditLog: [
        {
          id: 'aud-ml-10-1',
          timestamp: '2026-12-01T17:00:00.000Z',
          actorId: 'mem-prod-talent',
          actorName: 'Clara Lin',
          actorRole: 'Talent & Unit Coordinator',
          action: 'Submitted',
          note: 'All 7 talent reel cuts delivered for L1 lead verification.',
          tier: 1,
        },
      ],
    }),
    instantiateSeedTask(monsoon, mtMap['mt-11'], {
      assigneeId: 'mem-ih-pr',
      assigneeName: 'Rohan Malhotra',
      status: 'In Execution',
      currentTier: 0,
      checklist: [
        {...mtMap['mt-11'].checklist[0], completed: true},
        {...mtMap['mt-11'].checklist[1], completed: true},
        {...mtMap['mt-11'].checklist[2], completed: false},
      ],
      executionNotes: 'KDM keys verified at Mumbai & London flagship screens; locking talent arrival schedule.',
    }),

    // Velocity 94 (Release Mar 5, 2027 - Onboarding)
    instantiateSeedTask(velocity, mtMap['mt-01'], {
      assigneeId: 'mem-ih-lead',
      assigneeName: 'Arjun Deshmukh',
      status: 'In Execution',
      currentTier: 0,
      checklist: [
        {...mtMap['mt-01'].checklist[0], completed: true},
        {...mtMap['mt-01'].checklist[1], completed: false},
        {...mtMap['mt-01'].checklist[2], completed: false},
      ],
      executionNotes: 'Drafting IMAX positioning deck with Apex Garage archival team.',
    }),
    instantiateSeedTask(velocity, mtMap['mt-02'], {
      assigneeId: 'mem-prod-line',
      assigneeName: 'Vikram Sethi',
      status: 'Pending L1 Review',
      currentTier: 1,
      checklist: mtMap['mt-02'].checklist.map((c) => ({...c, completed: true})),
      executionNotes: '35mm pit-lane archival negatives scanned to 4K stills.',
      deliverableUrl: 'https://vault.horizonfilms.studio/velocity94/stills-4k',
      auditLog: [
        {
          id: 'aud-v94-2-1',
          timestamp: '2026-11-30T15:00:00.000Z',
          actorId: 'mem-prod-line',
          actorName: 'Vikram Sethi',
          actorRole: 'Line Producer & EPK Unit',
          action: 'Submitted',
          note: 'Uploaded 45 archival stills + clearance log.',
          tier: 1,
        },
      ],
    }),
    instantiateSeedTask(velocity, mtMap['mt-03'], {
      assigneeId: 'mem-ih-social',
      assigneeName: 'Sana Kapoor',
      status: 'Not Started',
      currentTier: 0,
    }),
  ];
}

export async function ensureSeeded(): Promise<void> {
  const [existingTeams, existingRoles, existingProjects] = await Promise.all([
    db.scanByEntityType<TeamConfig>('TEAM_CONFIG'),
    db.scanByEntityType<AccessRoleConfig>('ROLE_CONFIG'),
    db.scanByEntityType<MovieProject>('PROJECT'),
  ]);

  const now = new Date().toISOString();

  if (existingTeams.length === 0) {
    for (const team of SEED_TEAMS) {
      await db.put({
        PK: `CONFIG#TEAM#${team.id}`,
        SK: 'META',
        entityType: 'TEAM_CONFIG',
        data: {...team, updatedAt: now},
        updatedAt: now,
      });
    }
  }

  if (existingRoles.length === 0) {
    for (const role of SEED_ACCESS_ROLES) {
      await db.put({
        PK: `CONFIG#ROLE#${role.id}`,
        SK: 'META',
        entityType: 'ROLE_CONFIG',
        data: {...role, updatedAt: now},
        updatedAt: now,
      });
    }
  }

  if (existingProjects.length > 0) {
    const existingMembers = await db.scanByEntityType<TeamMember>('TEAM_MEMBER');
    const hasAdmin = existingMembers.some((m) => m.data.roleType === 'Admin');
    if (!hasAdmin) {
      const adminMember = SEED_TEAM_MEMBERS[0];
      await db.put({
        PK: `USER#${adminMember.id}`,
        SK: 'META',
        entityType: 'TEAM_MEMBER',
        data: adminMember,
        updatedAt: now,
      });
    }
    return;
  }

  for (const member of SEED_TEAM_MEMBERS) {
    await db.put({
      PK: `USER#${member.id}`,
      SK: 'META',
      entityType: 'TEAM_MEMBER',
      data: member,
      updatedAt: now,
    });
  }

  for (const mt of SEED_MASTER_TASKS) {
    await db.put({
      PK: `MASTER_TASK#${mt.id}`,
      SK: 'META',
      entityType: 'MASTER_TASK',
      data: mt,
      updatedAt: mt.updatedAt,
    });
  }

  for (const proj of SEED_PROJECTS) {
    await db.put({
      PK: `PROJECT#${proj.id}`,
      SK: 'META',
      entityType: 'PROJECT',
      data: proj,
      updatedAt: proj.updatedAt,
    });
  }

  for (const pt of buildSeedProjectTasks()) {
    await db.put({
      PK: `PROJECT#${pt.projectId}`,
      SK: `TASK#${pt.id}`,
      entityType: 'PROJECT_TASK',
      data: pt,
      updatedAt: pt.updatedAt,
    });
  }
}
