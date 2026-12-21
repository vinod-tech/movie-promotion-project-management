import {Check, ChevronRight, Upload, X} from 'lucide-react';
import {useMemo, useRef, useState} from 'react';
import {
  addDaysToIsoDate,
  ApprovalStepConfig,
  BudgetTier,
  CAMPAIGN_PHASES,
  isValidPosterRef,
  MasterTask,
  memberHasProductionHouse,
  TeamMember,
} from '../../shared/types';
import {api} from '../lib/api';
import {PosterImage} from './PosterImage';

interface OnboardingWizardProps {
  masterTasks: MasterTask[];
  teamMembers: TeamMember[];
  productionHouses?: string[];
  activeActorId: string;
  onComplete: (newProjectId: string) => Promise<void>;
}

const POSTER_PRESETS = [
  {
    label: 'The Obsidian Horizon Style',
    url: '/src/assets/images/poster_obsidian_horizon_1796231133411.jpg',
  },
  {
    label: 'Monsoon Letters Style',
    url: '/src/assets/images/poster_monsoon_letters_1796231134840.jpg',
  },
  {
    label: 'Velocity 94 Style',
    url: '/src/assets/images/poster_velocity_ninetyfour_1796231134786.jpg',
  },
];

export function OnboardingWizard({
  masterTasks,
  teamMembers,
  productionHouses = [],
  activeActorId,
  onComplete,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [title, setTitle] = useState('');
  const [code, setCode] = useState('IHP-2027-04');
  const [director, setDirector] = useState('');
  const [productionHouse, setProductionHouse] = useState('');
  const [genre, setGenre] = useState('Drama Thriller');
  const [releaseDate, setReleaseDate] = useState('2027-05-14');
  const [territory, setTerritory] = useState('Global Theatrical');
  const [budgetTier, setBudgetTier] = useState<BudgetTier>('Tentpole');
  const [posterUrl, setPosterUrl] = useState(POSTER_PRESETS[0].url);
  const [posterS3Key, setPosterS3Key] = useState('');
  const [synopsis, setSynopsis] = useState('');

  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>(() =>
    masterTasks.filter((m) => m.priority === 'Critical' || m.priority === 'High').map((m) => m.id),
  );

  const [l1Id, setL1Id] = useState('');
  const [l2Id, setL2Id] = useState('');
  const [l3Id, setL3Id] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [posterUploading, setPosterUploading] = useState(false);
  const [posterFileName, setPosterFileName] = useState('');
  const [error, setError] = useState('');
  const posterInputRef = useRef<HTMLInputElement | null>(null);

  const groupedMaster = useMemo(() => {
    return CAMPAIGN_PHASES.map((phase) => ({
      phase,
      tasks: masterTasks.filter((m) => m.phase === phase),
    }));
  }, [masterTasks]);

  const eligibleReviewers = useMemo(() => {
    if (!productionHouse.trim()) return [];
    return teamMembers.filter((m) =>
      memberHasProductionHouse(m, productionHouse),
    );
  }, [teamMembers, productionHouse]);

  function toggleTask(id: string) {
    setSelectedTaskIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function applyPreset(preset: 'tentpole' | 'indie' | 'all' | 'clear') {
    if (preset === 'all') {
      setSelectedTaskIds(masterTasks.map((m) => m.id));
    } else if (preset === 'clear') {
      setSelectedTaskIds([]);
    } else if (preset === 'tentpole') {
      setSelectedTaskIds(
        masterTasks
          .filter((m) => m.priority === 'Critical' || m.priority === 'High')
          .map((m) => m.id),
      );
    } else {
      setSelectedTaskIds(
        masterTasks
          .filter(
            (m) =>
              m.phase === 'Pre-Release & Teaser' ||
              m.phase === 'Press & Junket' ||
              m.phase === 'Post-Release & Awards',
          )
          .map((m) => m.id),
      );
    }
  }

  async function handlePosterUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please upload a JPG, PNG, or WebP poster image.');
      e.target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Poster image must be 10 MB or smaller.');
      e.target.value = '';
      return;
    }
    setPosterUploading(true);
    try {
      const uploaded = await api.uploadPoster(file, 'onboarding');
      setPosterUrl(uploaded.url);
      setPosterS3Key(uploaded.s3Key);
      setPosterFileName(file.name);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPosterUploading(false);
      e.target.value = '';
    }
  }

  async function handleLaunchProject() {
    setError('');
    if (!title.trim() || !director.trim() || !productionHouse.trim()) {
      setError('Please provide Film Title, Director, and Production House.');
      setStep(1);
      return;
    }
    if (!posterS3Key && !isValidPosterRef(posterUrl)) {
      setError('Poster must be a valid S3 image upload, studio preset, or https:// URL.');
      setStep(1);
      return;
    }

    setSubmitting(true);
    try {
      const m1 = teamMembers.find((m) => m.id === l1Id);
      const m2 = teamMembers.find((m) => m.id === l2Id);
      const m3 = teamMembers.find((m) => m.id === l3Id);

      const approvalHierarchy: ApprovalStepConfig[] = [
        {
          tier: 1,
          roleLabel: 'Campaign / Unit Lead',
          org: m1?.org || 'iHorse',
          approverId: m1?.id || '',
          approverName: m1?.name || 'Unassigned',
        },
        {
          tier: 2,
          roleLabel: 'iHorse Creative Director',
          org: m2?.org || 'iHorse',
          approverId: m2?.id || '',
          approverName: m2?.name || 'Unassigned',
        },
        {
          tier: 3,
          roleLabel: 'Production Executive Sign-Off',
          org: m3?.org || 'Production',
          approverId: m3?.id || '',
          approverName: m3?.name || 'Unassigned',
        },
      ];

      const res = await api.createProject(
        {
          title: title.trim(),
          code: code.trim(),
          director: director.trim(),
          productionHouse: productionHouse.trim(),
          genre: genre.trim(),
          releaseDate,
          territory: territory.trim(),
          budgetTier,
          posterUrl,
          ...(posterS3Key ? {posterS3Key} : {}),
          synopsis: synopsis.trim(),
          selectedMasterTaskIds: selectedTaskIds,
          approvalHierarchy,
          teamMemberIds: [],
        },
        activeActorId,
      );

      await onComplete(res.project.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Movie Onboarding
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Register a new theatrical release, select promotional activities from the Master Library, and initialize its approval hierarchy.
        </p>
      </div>

      {/* 3-Step Indicator */}
      <div className="grid grid-cols-3 bg-white border border-slate-200 rounded-lg divide-x divide-slate-200">
        {[
          {num: 1, label: '01. Movie Details'},
          {num: 2, label: '02. Master Checklist Selection'},
          {num: 3, label: '03. Hierarchy & Launch'},
        ].map((item) => {
          const active = step === item.num;
          const done = step > item.num;
          return (
            <button
              key={item.num}
              type="button"
              onClick={() => setStep(item.num as 1 | 2 | 3)}
              className={`px-5 py-3.5 text-left text-xs font-medium transition-colors flex items-center justify-between ${
                active
                  ? 'bg-slate-900 text-white'
                  : done
                    ? 'bg-slate-50 text-emerald-700'
                    : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              <span>{item.label}</span>
              {done && <Check className="w-3.5 h-3.5" />}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Step 1: Film Details */}
      {step === 1 && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">
                    Movie Title *
                  </label>
                  <input
                    required
                    placeholder="e.g. Glass Harbor"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full h-9 px-3 rounded border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Campaign Code
                  </label>
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full h-9 px-3 rounded border border-slate-200 font-mono text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Director *
                  </label>
                  <input
                    required
                    placeholder="Director name"
                    value={director}
                    onChange={(e) => setDirector(e.target.value)}
                    className="w-full h-9 px-3 rounded border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Production House *
                  </label>
                  <input
                    required
                    list="onboarding-production-houses"
                    placeholder="Select or enter studio name"
                    value={productionHouse}
                    onChange={(e) => setProductionHouse(e.target.value)}
                    className="w-full h-9 px-3 rounded border border-slate-200"
                  />
                  <datalist id="onboarding-production-houses">
                    {productionHouses.map((house) => (
                      <option key={house} value={house} />
                    ))}
                  </datalist>
                  {productionHouses.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {productionHouses.slice(0, 6).map((house) => (
                        <button
                          key={house}
                          type="button"
                          onClick={() => setProductionHouse(house)}
                          className={`px-2 py-0.5 rounded border text-[11px] transition-colors ${
                            productionHouse.trim().toLowerCase() ===
                            house.toLowerCase()
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {house}
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="text-[11px] text-slate-400 mt-1">
                    Users assigned to this Production House automatically gain access to the movie.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Target Release Date *
                  </label>
                  <input
                    type="date"
                    value={releaseDate}
                    onChange={(e) => setReleaseDate(e.target.value)}
                    className="w-full h-9 px-3 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Budget Tier
                  </label>
                  <select
                    value={budgetTier}
                    onChange={(e) =>
                      setBudgetTier(e.target.value as BudgetTier)
                    }
                    className="w-full h-9 px-3 rounded border border-slate-200 bg-white"
                  >
                    <option value="Tentpole">Tentpole</option>
                    <option value="Mid-Budget">Mid-Budget</option>
                    <option value="Prestige Indie">Prestige Indie</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Genre
                  </label>
                  <input
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    className="w-full h-9 px-3 rounded border border-slate-200"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Distribution Territory
                </label>
                <input
                  value={territory}
                  onChange={(e) => setTerritory(e.target.value)}
                  className="w-full h-9 px-3 rounded border border-slate-200"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Logline / Campaign Synopsis
                </label>
                <textarea
                  rows={3}
                  value={synopsis}
                  onChange={(e) => setSynopsis(e.target.value)}
                  placeholder="Brief theatrical positioning note..."
                  className="w-full p-3 rounded border border-slate-200"
                />
              </div>
            </div>

            {/* Key Art / Poster Selection */}
            <div className="space-y-3">
              <label className="block font-medium text-slate-700">
                Key Art / Poster Image
              </label>
              <PosterImage
                src={posterUrl}
                alt="Selected film poster preview"
                title={title || 'New Film'}
                className="w-40 h-56"
              />

              <div className="space-y-2 pt-1">
                <input
                  ref={posterInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePosterUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={posterUploading}
                  onClick={() => posterInputRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {posterUploading
                      ? 'Uploading to S3...'
                      : 'Upload Key Art to S3 (JPG / PNG / WebP)'}
                  </span>
                </button>

                {posterS3Key && (
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800">
                    <span className="truncate">
                      S3 (movie-promotion): {posterFileName || 'Custom Key Art'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPosterUrl(POSTER_PRESETS[0].url);
                        setPosterS3Key('');
                        setPosterFileName('');
                      }}
                      aria-label="Remove uploaded poster"
                      className="text-emerald-700 hover:text-emerald-950 shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <span className="text-[11px] text-slate-500 block pt-1">
                  Or Select Studio Placeholder Art:
                </span>
                {POSTER_PRESETS.map((preset) => (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => {
                      setPosterUrl(preset.url);
                      setPosterS3Key('');
                      setPosterFileName('');
                    }}
                    className={`w-full text-left px-3 py-1.5 rounded border text-xs transition-colors ${
                      posterUrl === preset.url && !posterS3Key
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}

                {!posterS3Key && (
                  <div className="pt-1">
                    <input
                      type="url"
                      value={posterUrl}
                      onChange={(e) => {
                        setPosterUrl(e.target.value);
                        setPosterS3Key('');
                      }}
                      placeholder="Or paste https:// poster URL"
                      className="w-full h-8 px-2.5 rounded border border-slate-200 font-mono text-[11px]"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex justify-end">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 h-9 px-5 rounded bg-slate-900 text-white font-medium hover:bg-slate-800"
            >
              <span>Continue to Task Selection</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Select Applicable Master Library Tasks */}
      {step === 2 && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Select Master Promotional Activities ({selectedTaskIds.length}{' '}
                selected)
              </h2>
              <p className="text-slate-500 mt-0.5">
                Due dates are automatically computed relative to release date{' '}
                <span className="font-mono font-medium text-slate-800">
                  {releaseDate}
                </span>
                .
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => applyPreset('tentpole')}
                className="h-8 px-3 rounded border border-slate-200 hover:bg-slate-50 font-medium text-slate-700"
              >
                Core & Critical Bundle
              </button>
              <button
                type="button"
                onClick={() => applyPreset('indie')}
                className="h-8 px-3 rounded border border-slate-200 hover:bg-slate-50 font-medium text-slate-700"
              >
                Festival / Indie Bundle
              </button>
              <button
                type="button"
                onClick={() => applyPreset('all')}
                className="h-8 px-3 rounded border border-slate-200 hover:bg-slate-50 font-medium text-slate-700"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => applyPreset('clear')}
                className="h-8 px-3 rounded border border-slate-200 hover:bg-slate-50 text-slate-500"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="space-y-6">
            {groupedMaster.map((group) =>
              group.tasks.length === 0 ? null : (
                <div key={group.phase}>
                  <h3 className="text-xs font-semibold text-slate-900 mb-2">
                    {group.phase}
                  </h3>
                  <div className="border border-slate-200 rounded-md divide-y divide-slate-200">
                    {group.tasks.map((mt) => {
                      const checked = selectedTaskIds.includes(mt.id);
                      const computedDue = addDaysToIsoDate(
                        releaseDate,
                        mt.defaultOffsetDays,
                      );
                      return (
                        <label
                          key={mt.id}
                          className={`flex items-center justify-between gap-4 p-3 cursor-pointer transition-colors ${
                            checked ? 'bg-slate-50' : 'hover:bg-slate-50/50'
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleTask(mt.id)}
                              className="mt-0.5"
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900">
                                {mt.title}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {mt.code} · {mt.defaultTeam} Team ·{' '}
                                {mt.checklist.length} checklist items ·{' '}
                                {mt.approvalTiers === 0
                                  ? '0-Tier (No Approval)'
                                  : `${mt.approvalTiers}-Tier review`}
                              </div>
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums text-slate-700 shrink-0">
                            <div>{computedDue}</div>
                            <div className="text-[11px] text-slate-400">
                              {mt.defaultOffsetDays >= 0
                                ? `T+${mt.defaultOffsetDays}d`
                                : `T${mt.defaultOffsetDays}d`}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ),
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="h-9 px-4 rounded border border-slate-200 text-slate-700 font-medium hover:bg-slate-50"
            >
              Back to Details
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-1.5 h-9 px-5 rounded bg-slate-900 text-white font-medium hover:bg-slate-800"
            >
              <span>Configure Hierarchy</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Hierarchy & Launch */}
      {step === 3 && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6 text-xs">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Define Approval Hierarchy & Launch Campaign
            </h2>
            <p className="text-slate-500 mt-0.5">
              Optionally assign reviewers from <span className="font-medium text-slate-700">{productionHouse || 'this Production House'}</span>, or leave unassigned to configure later.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 border border-slate-200 rounded-md space-y-2">
              <div className="font-semibold text-slate-900">
                Tier 1 · Campaign / Unit Lead
              </div>
              <p className="text-[11px] text-slate-500">
                Initial verification of deliverable completeness & technical specs.
              </p>
              <select
                value={
                  eligibleReviewers.some((m) => m.id === l1Id) ? l1Id : ''
                }
                onChange={(e) => setL1Id(e.target.value)}
                className="w-full h-9 px-2.5 rounded border border-slate-200 bg-white"
              >
                <option value="">-- No User Assigned (Default) --</option>
                {eligibleReviewers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.org})
                  </option>
                ))}
              </select>
            </div>

            <div className="p-4 border border-slate-200 rounded-md space-y-2">
              <div className="font-semibold text-slate-900">
                Tier 2 · iHorse Creative Director
              </div>
              <p className="text-[11px] text-slate-500">
                Brand positioning, creative quality, and campaign alignment review.
              </p>
              <select
                value={
                  eligibleReviewers.some((m) => m.id === l2Id) ? l2Id : ''
                }
                onChange={(e) => setL2Id(e.target.value)}
                className="w-full h-9 px-2.5 rounded border border-slate-200 bg-white"
              >
                <option value="">-- No User Assigned (Default) --</option>
                {eligibleReviewers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.org})
                  </option>
                ))}
              </select>
            </div>

            <div className="p-4 border border-slate-200 rounded-md space-y-2">
              <div className="font-semibold text-slate-900">
                Tier 3 · Production Executive Sign-Off
              </div>
              <p className="text-[11px] text-slate-500">
                Final studio & filmmaker sign-off before public release.
              </p>
              <select
                value={
                  eligibleReviewers.some((m) => m.id === l3Id) ? l3Id : ''
                }
                onChange={(e) => setL3Id(e.target.value)}
                className="w-full h-9 px-2.5 rounded border border-slate-200 bg-white"
              >
                <option value="">-- No User Assigned (Default) --</option>
                {eligibleReviewers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.org})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-900">
                Ready to Onboard: {title || 'Untitled Movie'}
              </div>
              <div className="text-slate-500 mt-0.5 font-mono tabular-nums">
                Release {releaseDate} · {selectedTaskIds.length} tasks from
                Master Library · {budgetTier}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="h-9 px-4 rounded border border-slate-200 text-slate-700 font-medium hover:bg-slate-50"
            >
              Back to Task Selection
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleLaunchProject}
              className="h-9 px-6 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              {submitting ? 'Creating Campaign...' : 'Launch Movie Campaign'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
