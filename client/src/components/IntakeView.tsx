import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowUp, Check, CheckCircle2, ChevronDown, Cog, Droplets, History, Minus, Package, Pencil, Phone, Pin, Plus, Search, Share2, Trash2, X } from 'lucide-react';
import {
  createBikeModel,
  createMechanic,
  lookupCustomerOrPlate,
  removeMechanic,
  updateMechanic,
  type BikeModelDto,
  type JobPriority,
  type JobType,
  type LookupResponse,
  type MechanicDto,
  type PackageDto,
  type PartDto,
  type VehicleLookupDto,
} from '../net/motoNet';

interface IntakeViewProps {
  token: string;
  bikeModels: BikeModelDto[];
  parts: PartDto[];
  packages: PackageDto[];
  currency: string;
  mechanics: MechanicDto[];
  isAdmin: boolean;
  busy: boolean;
  onBack: () => void;
  onModelAdded: (model: BikeModelDto) => void;
  onMechanicsChanged: (next: MechanicDto[]) => void;
  onSubmitIntake: (payload: {
    customerName: string;
    customerPhone: string;
    make: string;
    model: string;
    plateNumber: string;
    mileageKm: number;
    bikeModelId: string | null;
    title: string;
    description?: string | null;
    jobType: JobType;
    priority: JobPriority;
    assignedMechanicLabel: string;
    promisedAt: string | null;
    packageId: string | null;
    estimatedCost: number | null;
    initialParts: { partItemId: string; quantity: number }[];
    shareWhatsapp?: boolean;
  }) => Promise<boolean>;
}

const DEFAULT_BRANDS = ['KTM', 'Yamaha', 'Bajaj', 'Honda', 'TVS', 'Hero'];
const CUSTOM_BRANDS_KEY = 'mp_custom_brands';

function loadCustomBrands(): string[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_BRANDS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function mergeBrandLists(...lists: string[][]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    for (const raw of list) {
      const clean = raw.trim();
      if (!clean || clean.toUpperCase() === 'ALL' || clean.toUpperCase() === 'UNIVERSAL') continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(clean);
      }
    }
  }
  return out;
}

interface PresetNote {
  label: string;
  pinned: boolean;
  builtIn?: boolean;
}

const DEFAULT_PRESET_NOTES: PresetNote[] = [
  { label: 'General Service', pinned: true, builtIn: true },
  { label: 'Oil Change', pinned: true, builtIn: true },
  { label: 'Brake Noise', pinned: true, builtIn: true },
  { label: 'Chain / Sprocket', pinned: true, builtIn: true },
  { label: 'Clutch', pinned: true, builtIn: true },
  { label: 'Electrical', pinned: true, builtIn: true },
  { label: 'Fork Oil Leak', pinned: false, builtIn: true },
  { label: 'Washing & Polish', pinned: false, builtIn: true },
  { label: 'Battery Check', pinned: false, builtIn: true },
  { label: 'Tyre Puncture', pinned: false, builtIn: true },
];

const SAVED_PRESETS_KEY = 'mp_quick_notes_presets_v2';

function loadPresetNotes(): PresetNote[] {
  try {
    const raw = window.localStorage.getItem(SAVED_PRESETS_KEY);
    if (!raw) return DEFAULT_PRESET_NOTES;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_PRESET_NOTES;
    return parsed.filter(
      (x): x is PresetNote => typeof x === 'object' && x !== null && typeof (x as PresetNote).label === 'string'
    );
  } catch {
    return DEFAULT_PRESET_NOTES;
  }
}

function savePresetNotes(list: PresetNote[]) {
  try {
    window.localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

function buildEtaOptions(): { label: string; display: string; iso: () => string }[] {
  const twoHrs = new Date(Date.now() + 2 * 3600000);
  const today5 = new Date();
  today5.setHours(17, 0, 0, 0);
  if (today5.getTime() < Date.now()) today5.setDate(today5.getDate() + 1);
  const today730 = new Date();
  today730.setHours(19, 30, 0, 0);
  if (today730.getTime() < Date.now()) today730.setDate(today730.getDate() + 1);
  const tmrw11 = new Date();
  tmrw11.setDate(tmrw11.getDate() + 1);
  tmrw11.setHours(11, 0, 0, 0);

  return [
    { label: 'In 2 Hours', display: twoHrs.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }), iso: () => twoHrs.toISOString() },
    { label: 'Today 5:00 PM', display: 'Today, 5:00 PM', iso: () => today5.toISOString() },
    { label: 'Today 7:30 PM', display: 'Today, 7:30 PM', iso: () => today730.toISOString() },
    { label: 'Tomorrow 11 AM', display: 'Tomorrow, 11:00 AM', iso: () => tmrw11.toISOString() },
  ];
}

export function IntakeView({ token, bikeModels, parts, packages, currency, mechanics, isAdmin, busy, onBack, onModelAdded, onMechanicsChanged, onSubmitIntake }: IntakeViewProps) {
  const etaOptions = useMemo(() => buildEtaOptions(), []);
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null);
  const [selectedParts, setSelectedParts] = useState<{ part: PartDto; quantity: number }[]>([]);
  const [partQuery, setPartQuery] = useState('');
  const [partBrandFilter, setPartBrandFilter] = useState<string>('BIKE');
  const [showPartsPicker, setShowPartsPicker] = useState(false);
  const [estimatedCostInput, setEstimatedCostInput] = useState('');
  const [savingModel, setSavingModel] = useState(false);
  const [customBrands, setCustomBrands] = useState<string[]>(() => loadCustomBrands());
  const [addingBrand, setAddingBrand] = useState(false);
  const [newBrandInput, setNewBrandInput] = useState('');
  const [editingTeam, setEditingTeam] = useState(false);
  const [newMechInput, setNewMechInput] = useState('');
  const [editingMechId, setEditingMechId] = useState<string | null>(null);
  const [editingMechName, setEditingMechName] = useState('');

  // Returning customer lookup
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<LookupResponse | null>(null);
  const [loadedBike, setLoadedBike] = useState<VehicleLookupDto | null>(null);

  // Vehicle & Owner
  const [make, setMake] = useState('KTM');
  const [modelInput, setModelInput] = useState('');
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [plateNumber, setPlateNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shareWhatsapp, setShareWhatsapp] = useState(true);

  // ETA & dynamic multi-item check-in notes + customizable Top 6 presets
  const [etaIndex, setEtaIndex] = useState<number | 'custom'>(1);
  const [customEtaIso, setCustomEtaIso] = useState(() => {
    const d = new Date(Date.now() + 3 * 3600000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [noteItems, setNoteItems] = useState<string[]>([]);
  const [draftNote, setDraftNote] = useState('');
  const [presets, setPresets] = useState<PresetNote[]>(() => loadPresetNotes());
  const [showAllPresets, setShowAllPresets] = useState(false);
  const [managingPresets, setManagingPresets] = useState(false);
  const [newPresetText, setNewPresetText] = useState('');
  const [editingPresetLabel, setEditingPresetLabel] = useState<string | null>(null);
  const [editingPresetDraft, setEditingPresetDraft] = useState('');
  const [jobType, setJobType] = useState<JobType>('QUICK_SERVICE');
  const [assignedMechanic, setAssignedMechanic] = useState(mechanics[0]?.name ?? 'J. Vigin (Owner)');

  const comboboxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (mechanics.length > 0 && !mechanics.some((m) => m.name === assignedMechanic)) {
      setAssignedMechanic(mechanics[0].name);
    }
  }, [mechanics, assignedMechanic]);

  useEffect(() => {
    const q = lookupQuery.trim();
    if (q.length < 2) {
      setLookupResult(null);
      setLookupLoading(false);
      return;
    }
    setLookupLoading(true);
    const timer = window.setTimeout(() => {
      lookupCustomerOrPlate(token, q)
        .then(setLookupResult)
        .catch(() => setLookupResult(null))
        .finally(() => setLookupLoading(false));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [lookupQuery, token]);

  useEffect(() => {
    function onDocClick(event: MouseEvent) {
      if (comboboxRef.current && !comboboxRef.current.contains(event.target as Node)) {
        setModelMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const availableBrands = useMemo(
    () => mergeBrandLists(DEFAULT_BRANDS, bikeModels.map((m) => m.brand), customBrands),
    [bikeModels, customBrands]
  );

  function handleAddBrand() {
    const clean = newBrandInput.trim();
    if (!clean) return;
    const existing = availableBrands.find((b) => b.toLowerCase() === clean.toLowerCase());
    if (existing) {
      setMake(existing);
      setNewBrandInput('');
      setAddingBrand(false);
      return;
    }
    const next = [...customBrands, clean];
    setCustomBrands(next);
    try {
      window.localStorage.setItem(CUSTOM_BRANDS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    setMake(clean);
    setModelInput('');
    setSelectedModelId(null);
    setNewBrandInput('');
    setAddingBrand(false);
  }

  const matchingModels = useMemo(() => {
    const q = modelInput.trim().toLowerCase();
    return bikeModels.filter((m) => {
      const brandMatch = m.brand.toLowerCase() === make.toLowerCase() || (q.length > 0 && m.modelName.toLowerCase().includes(q));
      const textMatch = !q || m.modelName.toLowerCase().includes(q) || m.brand.toLowerCase().includes(q);
      return brandMatch && textMatch;
    });
  }, [bikeModels, make, modelInput]);

  const exactModelMatch = useMemo(() => {
    const clean = modelInput.trim().toLowerCase();
    if (!clean) return false;
    return bikeModels.some((m) => m.modelName.toLowerCase() === clean && m.brand.toLowerCase() === make.toLowerCase());
  }, [bikeModels, make, modelInput]);

  async function handleQuickAddModel() {
    const clean = modelInput.trim();
    if (!clean || savingModel) return;
    setSavingModel(true);
    try {
      const created = await createBikeModel(token, { brand: make, modelName: clean });
      onModelAdded(created);
      setSelectedModelId(created.id);
      setModelInput(created.modelName);
      setModelMenuOpen(false);
    } finally {
      setSavingModel(false);
    }
  }

  function applyReturningVehicle(v: VehicleLookupDto) {
    setLoadedBike(v);
    setMake(v.make);
    setModelInput(v.model);
    const foundModel = bikeModels.find(
      (m) => m.brand.toLowerCase() === v.make.toLowerCase() && m.modelName.toLowerCase() === v.model.toLowerCase()
    );
    setSelectedModelId(foundModel?.id ?? null);
    setPlateNumber(v.plateNumber);
    if (v.customerName) setCustomerName(v.customerName);
    if (v.customerPhone) setCustomerPhone(v.customerPhone);
    setLookupQuery('');
    setLookupResult(null);
  }

  function toggleQuickNote(note: string) {
    setNoteItems((prev) => (prev.includes(note) ? prev.filter((n) => n !== note) : [...prev, note]));
    if (note === 'General Service') setJobType('GENERAL_SERVICE');
    if (note === 'Brake Noise') setJobType('TYRE_BRAKE');
    if (note === 'Electrical') setJobType('ELECTRICAL');
  }

  const orderedPresets = useMemo(() => {
    const pinned = presets.filter((p) => p.pinned);
    const others = presets.filter((p) => !p.pinned);
    return [...pinned, ...others];
  }, [presets]);

  const topSix = orderedPresets.slice(0, 6);
  const extraCount = Math.max(0, orderedPresets.length - 6);
  const visiblePresets = showAllPresets ? orderedPresets : topSix;

  function updatePresets(updater: (prev: PresetNote[]) => PresetNote[]) {
    setPresets((prev) => {
      const next = updater(prev);
      savePresetNotes(next);
      return next;
    });
  }

  function addDraftNote(saveAsPreset = false) {
    const clean = draftNote.trim();
    if (!clean) return;
    setNoteItems((prev) => (prev.some((n) => n.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean]));
    if (saveAsPreset) {
      updatePresets((prev) => {
        if (prev.some((p) => p.label.toLowerCase() === clean.toLowerCase())) return prev;
        const pinnedCount = prev.filter((p) => p.pinned).length;
        return [...prev, { label: clean, pinned: pinnedCount < 6, builtIn: false }];
      });
    }
    setDraftNote('');
  }

  function handleAddPresetFromManager() {
    const clean = newPresetText.trim();
    if (!clean) return;
    updatePresets((prev) => {
      if (prev.some((p) => p.label.toLowerCase() === clean.toLowerCase())) return prev;
      const pinnedCount = prev.filter((p) => p.pinned).length;
      return [{ label: clean, pinned: pinnedCount < 6, builtIn: false }, ...prev];
    });
    setNewPresetText('');
  }

  function togglePinPreset(label: string) {
    updatePresets((prev) => {
      const target = prev.find((p) => p.label === label);
      if (!target) return prev;
      if (target.pinned) {
        return prev.map((p) => (p.label === label ? { ...p, pinned: false } : p));
      }
      const pinnedCount = prev.filter((p) => p.pinned).length;
      if (pinnedCount >= 6) {
        // Replace the last pinned item so Top 6 stays crisp and capped at 6
        const lastPinned = [...prev].reverse().find((p) => p.pinned);
        return prev.map((p) => {
          if (p.label === label) return { ...p, pinned: true };
          if (lastPinned && p.label === lastPinned.label) return { ...p, pinned: false };
          return p;
        });
      }
      return prev.map((p) => (p.label === label ? { ...p, pinned: true } : p));
    });
  }

  function movePresetUp(label: string) {
    updatePresets((prev) => {
      const idx = prev.findIndex((p) => p.label === label);
      if (idx <= 0) return prev;
      const next = [...prev];
      [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
      return next;
    });
  }

  function handleSavePresetRename(oldLabel: string) {
    const clean = editingPresetDraft.trim();
    if (!clean) return;
    updatePresets((prev) => {
      if (prev.some((p) => p.label !== oldLabel && p.label.toLowerCase() === clean.toLowerCase())) {
        return prev;
      }
      return prev.map((p) => (p.label === oldLabel ? { ...p, label: clean } : p));
    });
    setNoteItems((prev) => prev.map((item) => (item === oldLabel ? clean : item)));
    setEditingPresetLabel(null);
    setEditingPresetDraft('');
  }

  function handleResetPresets() {
    updatePresets(() => DEFAULT_PRESET_NOTES);
    setEditingPresetLabel(null);
    setEditingPresetDraft('');
  }

  function removeNoteItem(idx: number) {
    setNoteItems((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleQuickAddMechanic() {
    const clean = newMechInput.trim();
    if (clean.length < 2) return;
    const created = await createMechanic(token, { name: clean });
    onMechanicsChanged([...mechanics, created].sort((a, b) => a.name.localeCompare(b.name)));
    setAssignedMechanic(created.name);
    setNewMechInput('');
  }

  async function handleQuickRenameMechanic(id: string) {
    const clean = editingMechName.trim();
    if (clean.length < 2) return;
    const updated = await updateMechanic(token, id, { name: clean });
    onMechanicsChanged(mechanics.map((m) => (m.id === updated.id ? updated : m)));
    if (mechanics.find((m) => m.id === id)?.name === assignedMechanic) {
      setAssignedMechanic(updated.name);
    }
    setEditingMechId(null);
  }

  async function handleQuickRemoveMechanic(id: string) {
    await removeMechanic(token, id);
    const next = mechanics.filter((m) => m.id !== id);
    onMechanicsChanged(next);
    if (next.length > 0 && !next.some((m) => m.name === assignedMechanic)) {
      setAssignedMechanic(next[0].name);
    }
  }

  function removeSavedPreset(label: string) {
    updatePresets((prev) => prev.filter((p) => p.label !== label));
  }

  function setCustomEtaFromMinutes(mins: number) {
    const d = new Date(Date.now() + mins * 60000);
    const pad = (n: number) => String(n).padStart(2, '0');
    setCustomEtaIso(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
    setEtaIndex('custom');
  }

  function resolveEtaDisplay(): string {
    if (etaIndex === 'custom') {
      const parsed = new Date(customEtaIso);
      if (Number.isNaN(parsed.getTime())) return 'Custom';
      return parsed.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    }
    return etaOptions[etaIndex]?.display ?? '';
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!modelInput.trim()) {
      setModelMenuOpen(true);
      return;
    }
    const finalItems = draftNote.trim()
      ? [...noteItems, draftNote.trim()]
      : noteItems;
    const summaryTitle = finalItems.length > 0 ? finalItems.join(', ').slice(0, 138) : 'General inspection';
    const numberedDesc = finalItems.length > 1
      ? finalItems.map((item, i) => `${i + 1}. ${item}`).join('\n')
      : null;
    const promisedIso = etaIndex === 'custom'
      ? (Number.isNaN(new Date(customEtaIso).getTime()) ? null : new Date(customEtaIso).toISOString())
      : (etaOptions[etaIndex] ?? etaOptions[1]).iso();
    const parsedEst = estimatedCostInput.trim() === '' ? null : Number(estimatedCostInput);
    const validEst = parsedEst !== null && Number.isFinite(parsedEst) && parsedEst >= 0 ? parsedEst : null;
    const ok = await onSubmitIntake({
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      make: make.trim(),
      model: modelInput.trim(),
      plateNumber: plateNumber.trim().toUpperCase(),
      mileageKm: 0,
      bikeModelId: selectedModelId,
      title: summaryTitle,
      description: numberedDesc,
      jobType,
      priority: 'NORMAL',
      assignedMechanicLabel: assignedMechanic,
      promisedAt: promisedIso,
      packageId: selectedPackageId,
      estimatedCost: validEst,
      initialParts: selectedParts.map((sp) => ({ partItemId: sp.part.id, quantity: sp.quantity })),
      shareWhatsapp,
    });
    if (ok) {
      setLoadedBike(null);
      setModelInput('');
      setSelectedModelId(null);
      setPlateNumber('');
      setCustomerName('');
      setCustomerPhone('');
      setNoteItems([]);
      setDraftNote('');
      setSelectedPackageId(null);
      setSelectedParts([]);
      setPartQuery('');
      setShowPartsPicker(false);
      setEstimatedCostInput('');
    }
  }

  const filteredPackages = useMemo(() => {
    const selectedBrand = make.trim().toLowerCase();
    if (!selectedBrand) return packages;
    return packages.filter((pkg) => {
      const pkgBrand = pkg.brand.trim().toLowerCase();
      return pkgBrand === selectedBrand || pkgBrand === 'universal' || pkgBrand === 'all';
    });
  }, [packages, make]);

  useEffect(() => {
    if (selectedPackageId && !filteredPackages.some((p) => p.id === selectedPackageId)) {
      setSelectedPackageId(null);
    }
  }, [filteredPackages, selectedPackageId]);

  const selectedPkgTotal = useMemo(() => {
    const pkg = filteredPackages.find((p) => p.id === selectedPackageId);
    return pkg ? Number(pkg.totalPrice) : 0;
  }, [filteredPackages, selectedPackageId]);

  const selectedPartsTotal = useMemo(
    () => selectedParts.reduce((sum, sp) => sum + Number(sp.part.defaultPrice) * sp.quantity, 0),
    [selectedParts]
  );

  const combinedItemsTotal = selectedPkgTotal + selectedPartsTotal;

  const partFilterBrands = useMemo(
    () => mergeBrandLists([make], DEFAULT_BRANDS, parts.map((p) => p.brand)),
    [make, parts]
  );

  const filteredIntakeParts = useMemo(() => {
    const q = partQuery.trim().toLowerCase();
    return parts.filter((p) => {
      let matchBrand = true;
      if (partBrandFilter === 'BIKE') {
        matchBrand =
          p.brand.toLowerCase() === make.trim().toLowerCase() ||
          p.brand.toUpperCase() === 'UNIVERSAL';
      } else if (partBrandFilter !== 'ALL') {
        matchBrand =
          p.brand.toLowerCase() === partBrandFilter.toLowerCase() ||
          p.brand.toUpperCase() === 'UNIVERSAL';
      }
      const matchQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return matchBrand && matchQ;
    });
  }, [parts, partBrandFilter, make, partQuery]);

  const totalSelectedPartQty = useMemo(
    () => selectedParts.reduce((sum, x) => sum + x.quantity, 0),
    [selectedParts]
  );

  function addPartToIntake(part: PartDto) {
    setSelectedParts((prev) => {
      const idx = prev.findIndex((x) => x.part.id === part.id);
      if (idx === -1) return [...prev, { part, quantity: 1 }];
      const next = [...prev];
      next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
      return next;
    });
  }

  function changeIntakePartQty(partId: string, delta: number) {
    setSelectedParts((prev) =>
      prev
        .map((x) => (x.part.id === partId ? { ...x, quantity: x.quantity + delta } : x))
        .filter((x) => x.quantity > 0)
    );
  }

  return (
    <form className="intake-shell" onSubmit={handleSubmit}>
      {/* Top Bar (Mockup #2) */}
      <div className="intake-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button type="button" className="circle-btn" onClick={onBack} aria-label="Back to Floor">
            <ArrowLeft size={18} />
          </button>
          <div>
            <h2>Receive a Bike</h2>
            <div style={{ fontSize: 12, color: 'var(--ink-muted)', fontWeight: 500 }}>Quick 20-second intake</div>
          </div>
        </div>
        <span className="badge badge-teal mono">#MP-NEW</span>
      </div>

      {/* Distinct Branded Carbon Black Returning Customer Finder */}
      <section className="repeat-lookup-card" aria-label="Returning customer lookup">
        <div className="repeat-lookup-head">
          <span className="repeat-lookup-title">
            <History size={15} color="var(--orange-bright)" />
            Returning Customer?
          </span>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--carbon-muted)' }}>
            {lookupLoading ? 'Searching...' : 'Plate or phone'}
          </span>
        </div>
        <div className="pill-input-wrap">
          <Search size={16} className="search-icon" style={{ color: 'var(--ink-soft)' }} />
          <input
            type="text"
            className="repeat-search-input"
            placeholder="TN74... or WhatsApp number"
            value={lookupQuery}
            onChange={(e) => setLookupQuery(e.target.value)}
          />
          {lookupQuery && (
            <button type="button" className="eye-toggle" onClick={() => { setLookupQuery(''); setLookupResult(null); }}>
              <X size={16} />
            </button>
          )}
        </div>
        {lookupResult && lookupQuery.trim().length >= 2 && (
          <div className="repeat-results">
            {lookupResult.vehicles.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--carbon-muted)', fontWeight: 500, padding: '2px 4px' }}>
                No match found — enter details below.
              </div>
            ) : (
              lookupResult.vehicles.map((v) => (
                <button key={v.vehicleId} type="button" className="repeat-result-card" onClick={() => applyReturningVehicle(v)}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink)' }}>{v.plateNumber} · {v.make} {v.model}</div>
                    <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{v.customerName} {v.customerPhone ? `· ${v.customerPhone}` : ''}</div>
                  </div>
                  <span className="badge badge-teal">{v.recentJobs.length} visits</span>
                </button>
              ))
            )}
          </div>
        )}
        {loadedBike && (
          <div className="repeat-loaded-bar">
            <span style={{ fontWeight: 700 }}>Loaded {loadedBike.plateNumber} · {loadedBike.customerName}</span>
            <button type="button" className="shop-checkin-pill" style={{ height: 30, padding: '0 12px', fontSize: 11 }} onClick={() => setLoadedBike(null)}>
              Clear
            </button>
          </div>
        )}
      </section>

      {/* 1. Select Brand (Dynamic 3-col grid + Add Brand) */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 14, fontWeight: 800 }}>1. Select Brand</div>
          <button
            type="button"
            className="btn-ghost"
            style={{ height: 30, padding: '0 11px', fontSize: 11 }}
            onClick={() => setAddingBrand((v) => !v)}
          >
            {addingBrand ? 'Cancel' : (
              <>
                <Plus size={13} /> Add Brand
              </>
            )}
          </button>
        </div>
        {addingBrand && (
          <div className="check-add-row">
            <input
              className="pill-input"
              autoFocus
              style={{ height: 40, background: '#fff' }}
              placeholder="e.g. Royal Enfield, Suzuki..."
              value={newBrandInput}
              onChange={(e) => setNewBrandInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddBrand();
                }
              }}
            />
            <button
              type="button"
              className="check-add-btn"
              style={{ height: 40, padding: '0 16px', fontSize: 12 }}
              disabled={!newBrandInput.trim()}
              onClick={handleAddBrand}
            >
              <Plus size={14} /> Add
            </button>
          </div>
        )}
        <div className="brand-grid-3x2">
          {availableBrands.map((b) => (
            <button
              key={b}
              type="button"
              className={`brand-pill-btn ${make.toLowerCase() === b.toLowerCase() ? 'active' : ''}`}
              onClick={() => {
                if (make !== b) {
                  setMake(b);
                  setModelInput('');
                  setSelectedModelId(null);
                }
              }}
            >
              {b}
            </button>
          ))}
        </div>
      </section>

      {/* 2. Vehicle & Owner (Mockup #2) */}
      <section className="intake-step-card">
        <div style={{ fontSize: 15, fontWeight: 800 }}>2. Vehicle &amp; Owner</div>

        <div className="field-group">
          <label htmlFor="intake-plate">Registration Number</label>
          <input
            id="intake-plate"
            className="pill-input mono"
            placeholder="TN 74 A 24089"
            value={plateNumber}
            onChange={(e) => setPlateNumber(e.target.value.toUpperCase())}
            required
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div className="field-group combobox-wrap" ref={comboboxRef}>
            <label htmlFor="intake-model">Model</label>
            <div className="pill-input-wrap">
              <input
                id="intake-model"
                className="pill-input has-icon-right"
                autoComplete="off"
                placeholder={`Pick ${make}`}
                value={modelInput}
                onFocus={() => setModelMenuOpen(true)}
                onChange={(e) => {
                  setModelInput(e.target.value);
                  setSelectedModelId(null);
                  setModelMenuOpen(true);
                }}
                required
              />
              <button type="button" className="eye-toggle" onClick={() => setModelMenuOpen((o) => !o)} aria-label="Toggle models">
                <ChevronDown size={16} />
              </button>
            </div>
            {modelMenuOpen && (
              <div className="combobox-menu" role="listbox">
                {isAdmin && modelInput.trim() && !exactModelMatch && (
                  <button
                    type="button"
                    className="combobox-option"
                    style={{ background: 'var(--orange-soft)', color: 'var(--orange-burnt)', fontWeight: 700, marginBottom: 4 }}
                    disabled={savingModel}
                    onClick={handleQuickAddModel}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Plus size={14} strokeWidth={2.8} />
                      {savingModel ? 'Saving...' : `Add "${modelInput.trim()}"`}
                    </span>
                    <span className="badge badge-teal">{make}</span>
                  </button>
                )}
                {matchingModels.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`combobox-option ${selectedModelId === m.id ? 'selected' : ''}`}
                    onClick={() => {
                      setMake(m.brand);
                      setModelInput(m.modelName);
                      setSelectedModelId(m.id);
                      setModelMenuOpen(false);
                    }}
                  >
                    <span>{m.modelName}</span>
                    {selectedModelId === m.id && <Check size={14} />}
                  </button>
                ))}
                {modelInput.trim() && !exactModelMatch && (
                  <button type="button" className="combobox-option" onClick={() => { setSelectedModelId(null); setModelMenuOpen(false); }}>
                    <span>Use &ldquo;{modelInput.trim()}&rdquo;</span>
                    <span className="badge badge-muted">Custom</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="field-group">
            <label htmlFor="intake-name">Owner Name</label>
            <input
              id="intake-name"
              className="pill-input"
              placeholder="Arjun M."
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="field-group">
          <label htmlFor="intake-phone">Phone / WhatsApp for Live Tracking</label>
          <div className="pill-input-wrap">
            <Phone size={15} className="search-icon" />
            <input
              id="intake-phone"
              className="pill-input search-pill mono"
              inputMode="tel"
              placeholder="+91 98421 00412"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="wa-check-row" onClick={() => setShareWhatsapp((v) => !v)} role="checkbox" aria-checked={shareWhatsapp} tabIndex={0}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>Share tracking link via WhatsApp</div>
            <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>Customer sees live bay status &amp; ETA</div>
          </div>
          <div className={`wa-check-box ${shareWhatsapp ? 'checked' : ''}`}>
            {shareWhatsapp && <Check size={15} strokeWidth={3} />}
          </div>
        </div>
      </section>

      {/* 3. Estimated Delivery (2x2 Presets + Custom Duration / Exact Time Picker) */}
      <section className="intake-step-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 15, fontWeight: 800 }}>3. Estimated Delivery</span>
          <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--orange-burnt)' }}>
            {resolveEtaDisplay()}
          </span>
        </div>
        <div className="eta-grid-2x2">
          {etaOptions.map((opt, idx) => (
            <button key={opt.label} type="button" className={`eta-pill-btn ${etaIndex === idx ? 'active' : ''}`} onClick={() => setEtaIndex(idx)}>
              {opt.label}
            </button>
          ))}
        </div>
        <div className="select-pill-grid">
          {([
            ['+30m', 30],
            ['+1h', 60],
            ['+3h', 180],
            ['+5h', 300],
            ['+6h', 360],
          ] as const).map(([lbl, mins]) => (
            <button key={lbl} type="button" className="select-pill" onClick={() => setCustomEtaFromMinutes(mins)}>
              {lbl}
            </button>
          ))}
          <button
            type="button"
            className={`select-pill ${etaIndex === 'custom' ? 'active' : ''}`}
            onClick={() => setEtaIndex('custom')}
          >
            Custom Time
          </button>
        </div>
        {etaIndex === 'custom' && (
          <input
            type="datetime-local"
            className="pill-input mono"
            value={customEtaIso}
            onChange={(e) => setCustomEtaIso(e.target.value)}
          />
        )}
      </section>

      {/* 4. Quick Check-In Notes (Top 6 + More + Manage Top 6 + Unlimited Checklist) */}
      <section className="intake-step-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 15, fontWeight: 800 }}>4. Quick Check-In Notes</span>
            <span className="badge badge-muted mono">{noteItems.length}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn-ghost"
              style={{ height: 32, padding: '0 11px', fontSize: 11 }}
              onClick={() => setManagingPresets((v) => !v)}
            >
              <Pin size={12} />
              {managingPresets ? 'Done' : 'Edit Top 6'}
            </button>
          </div>
        </div>

        <div className="select-pill-grid" style={{ gap: 6 }}>
          {visiblePresets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className={`select-pill ${noteItems.includes(preset.label) ? 'active' : ''}`}
              style={{ height: 34, padding: '0 11px', fontSize: 12, whiteSpace: 'nowrap' }}
              onClick={() => toggleQuickNote(preset.label)}
            >
              {preset.label}
            </button>
          ))}
          {extraCount > 0 && (
            <button
              type="button"
              className="select-pill"
              style={{
                height: 34,
                padding: '0 11px',
                fontSize: 12,
                whiteSpace: 'nowrap',
                background: 'var(--orange-soft)',
                borderColor: '#f5d0b5',
                color: 'var(--orange-burnt)',
              }}
              onClick={() => setShowAllPresets((v) => !v)}
            >
              {showAllPresets ? 'Less' : `More +${extraCount}`}
            </button>
          )}
        </div>

        {/* Manage / Pin Top 6 & Add New Presets Drawer */}
        {managingPresets && (
          <div className="part-edit-drawer" style={{ gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--ink)' }}>Manage Quick Buttons</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ height: 24, padding: '0 8px', fontSize: 10.5 }}
                  onClick={handleResetPresets}
                >
                  Reset
                </button>
                <span className="badge badge-teal mono">{presets.filter((p) => p.pinned).length}/6 pinned</span>
              </div>
            </div>
            <div className="check-add-row">
              <input
                className="pill-input"
                style={{ height: 38, background: '#fff', fontSize: 13 }}
                placeholder="Add new quick button..."
                value={newPresetText}
                onChange={(e) => setNewPresetText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddPresetFromManager();
                  }
                }}
              />
              <button
                type="button"
                className="check-add-btn"
                style={{ height: 38, padding: '0 14px', fontSize: 12 }}
                disabled={!newPresetText.trim()}
                onClick={handleAddPresetFromManager}
              >
                <Plus size={14} /> Add
              </button>
            </div>
            <div className="check-notes-list">
              {orderedPresets.map((p, idx) => (
                <div key={p.label} className="check-note-row" style={{ background: '#fff', padding: '7px 10px' }}>
                  {editingPresetLabel === p.label ? (
                    <div className="check-add-row" style={{ width: '100%', gap: 6 }}>
                      <input
                        className="pill-input"
                        style={{ height: 32, fontSize: 12.5, padding: '0 12px' }}
                        value={editingPresetDraft}
                        autoFocus
                        onChange={(e) => setEditingPresetDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSavePresetRename(p.label);
                          } else if (e.key === 'Escape') {
                            setEditingPresetLabel(null);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="btn-carbon"
                        style={{ height: 32, padding: '0 12px', fontSize: 11 }}
                        onClick={() => handleSavePresetRename(p.label)}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ height: 32, padding: '0 10px', fontSize: 11 }}
                        onClick={() => setEditingPresetLabel(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <span style={{ fontSize: 12, fontWeight: 700, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.label}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                        <button
                          type="button"
                          className={`toggle-pill ${p.pinned ? 'on' : ''}`}
                          style={{ height: 28, padding: '0 9px', fontSize: 11 }}
                          onClick={() => togglePinPreset(p.label)}
                        >
                          <Pin size={11} />
                          {p.pinned ? 'Top 6' : 'Pin'}
                        </button>
                        {idx > 0 && (
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 28, height: 28, borderRadius: 8 }}
                            aria-label={`Move ${p.label} up`}
                            onClick={() => movePresetUp(p.label)}
                          >
                            <ArrowUp size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 28, height: 28, borderRadius: 8 }}
                          aria-label={`Edit ${p.label}`}
                          onClick={() => {
                            setEditingPresetLabel(p.label);
                            setEditingPresetDraft(p.label);
                          }}
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 28, height: 28, borderRadius: 8 }}
                          aria-label={`Delete ${p.label}`}
                          onClick={() => removeSavedPreset(p.label)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Add as many complaint/task lines as needed */}
        <div className="check-add-row">
          <input
            className="pill-input"
            placeholder="Type complaint & tap Add (e.g. Fork leak)..."
            value={draftNote}
            onChange={(e) => setDraftNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addDraftNote(false);
              }
            }}
          />
          <button
            type="button"
            className="check-add-btn"
            disabled={!draftNote.trim()}
            onClick={() => addDraftNote(false)}
          >
            <Plus size={16} />
            Add
          </button>
        </div>

        {draftNote.trim().length > 1 && (
          <button
            type="button"
            className="btn-ghost"
            style={{ alignSelf: 'flex-start', height: 32, padding: '0 12px', fontSize: 11 }}
            onClick={() => addDraftNote(true)}
          >
            <Plus size={13} />
            Add &amp; save &ldquo;{draftNote.trim()}&rdquo; as quick button
          </button>
        )}

        {noteItems.length > 0 && (
          <div className="check-notes-list">
            {noteItems.map((item, idx) => (
              <div key={`${item}-${idx}`} className="check-note-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span className="check-note-num">{idx + 1}</span>
                  <span>{item}</span>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 28, height: 28, borderRadius: 9 }}
                  aria-label={`Remove ${item}`}
                  onClick={() => removeNoteItem(idx)}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="field-group" style={{ paddingTop: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label style={{ paddingLeft: 4 }}>Assign Mechanic</label>
            {isAdmin && (
              <button
                type="button"
                className="btn-ghost"
                style={{ height: 28, padding: '0 10px', fontSize: 11 }}
                onClick={() => setEditingTeam((v) => !v)}
              >
                {editingTeam ? 'Done' : 'Edit Team'}
              </button>
            )}
          </div>
          <div className="select-pill-grid">
            {mechanics.map((m) => (
              <button key={m.id} type="button" className={`select-pill teal ${assignedMechanic === m.name ? 'active' : ''}`} onClick={() => setAssignedMechanic(m.name)}>
                {m.name}
              </button>
            ))}
          </div>
          {isAdmin && editingTeam && (
            <div className="part-edit-drawer" style={{ gap: 8, marginTop: 4 }}>
              <div className="check-add-row">
                <input
                  className="pill-input"
                  style={{ height: 38, background: '#fff', fontSize: 13 }}
                  placeholder="Add mechanic name..."
                  value={newMechInput}
                  onChange={(e) => setNewMechInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleQuickAddMechanic();
                    }
                  }}
                />
                <button
                  type="button"
                  className="check-add-btn"
                  style={{ height: 38, padding: '0 14px', fontSize: 12 }}
                  disabled={newMechInput.trim().length < 2}
                  onClick={() => void handleQuickAddMechanic()}
                >
                  <Plus size={14} /> Add
                </button>
              </div>
              <div className="check-notes-list">
                {mechanics.map((m) => (
                  <div key={m.id} className="check-note-row" style={{ background: '#fff', padding: '6px 10px' }}>
                    {editingMechId === m.id ? (
                      <div className="check-add-row" style={{ width: '100%' }}>
                        <input
                          className="pill-input"
                          style={{ height: 34, fontSize: 13 }}
                          value={editingMechName}
                          onChange={(e) => setEditingMechName(e.target.value)}
                        />
                        <button type="button" className="btn-carbon" style={{ height: 34, padding: '0 12px', fontSize: 11 }} onClick={() => void handleQuickRenameMechanic(m.id)}>
                          Save
                        </button>
                      </div>
                    ) : (
                      <>
                        <span style={{ fontSize: 12, fontWeight: 700 }}>{m.name}</span>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 28, height: 28, borderRadius: 8 }}
                            aria-label={`Edit ${m.name}`}
                            onClick={() => {
                              setEditingMechId(m.id);
                              setEditingMechName(m.name);
                            }}
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 28, height: 28, borderRadius: 8 }}
                            onClick={() => void handleQuickRemoveMechanic(m.id)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 5. Optional Service Package (filtered by selected brand + Universal) */}
      {packages.length > 0 && (
        <section className="intake-step-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 15, fontWeight: 800 }}>5. Service Package</span>
              <span className="badge badge-muted">{make ? `${make} · Universal` : 'Optional'}</span>
            </div>
            {selectedPackageId && (
              <button
                type="button"
                className="btn-ghost"
                style={{ height: 30, padding: '0 11px', fontSize: 11 }}
                onClick={() => setSelectedPackageId(null)}
              >
                Clear
              </button>
            )}
          </div>

          <div className="intake-pkg-list" role="radiogroup" aria-label="Service package">
            <button
              type="button"
              role="radio"
              aria-checked={selectedPackageId === null}
              className={`intake-pkg-row ${selectedPackageId === null ? 'active' : ''}`}
              onClick={() => setSelectedPackageId(null)}
            >
              <span className="intake-pkg-radio" aria-hidden="true">
                {selectedPackageId === null && <Check size={12} strokeWidth={3} />}
              </span>
              <span className="intake-pkg-info">
                <strong>None / Custom Job</strong>
                <small>Add parts and labor manually inside the job bill</small>
              </span>
              <span className="intake-pkg-price is-muted">Custom</span>
            </button>

            {filteredPackages.map((pkg) => {
              const active = selectedPackageId === pkg.id;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`intake-pkg-row ${active ? 'active' : ''}`}
                  onClick={() => setSelectedPackageId(active ? null : pkg.id)}
                >
                  <span className="intake-pkg-radio" aria-hidden="true">
                    {active && <Check size={12} strokeWidth={3} />}
                  </span>
                  <span className="intake-pkg-info">
                    <strong>{pkg.name}</strong>
                    <small>{pkg.brand} · {pkg.items.length} items included</small>
                  </span>
                  <span className="intake-pkg-price mono">
                    {currency}{Number(pkg.totalPrice).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </span>
                </button>
              );
            })}

            {filteredPackages.length === 0 && (
              <div style={{ fontSize: 12, color: 'var(--ink-muted)', padding: '6px 4px' }}>
                No preset packages for {make || 'this brand'} yet.
              </div>
            )}
          </div>
        </section>
      )}

      {/* 6. Optional Parts Needed Right at Check-In (clean standard grouped list + modal sheet) */}
      <section className="intake-step-card">
        <div className="intake-section-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 15, fontWeight: 800 }}>6. Parts Needed</span>
            <span className={`badge ${totalSelectedPartQty > 0 ? 'badge-teal mono' : 'badge-muted'}`}>
              {totalSelectedPartQty > 0 ? `${totalSelectedPartQty} ${totalSelectedPartQty === 1 ? 'item' : 'items'}` : 'Optional'}
            </span>
          </div>
          {selectedParts.length > 0 && (
            <button
              type="button"
              className="btn-ghost"
              style={{ height: 30, padding: '0 10px', fontSize: 11 }}
              onClick={() => setSelectedParts([])}
            >
              Clear
            </button>
          )}
        </div>

        {selectedParts.length > 0 && (
          <div className="intake-parts-group">
            {selectedParts.map(({ part, quantity }) => {
              const cat = part.category.toUpperCase();
              const Icon = cat === 'OIL' ? Droplets : cat === 'CONSUMABLE' ? Package : Cog;
              const lineTotal = Number(part.defaultPrice) * quantity;
              return (
                <div key={part.id} className="intake-parts-group-row">
                  <div className="intake-part-lead">
                    <div className="intake-part-icon" aria-hidden="true">
                      <Icon size={16} />
                    </div>
                    <div className="intake-part-meta">
                      <strong>{part.name}</strong>
                      <small className="mono">
                        {part.brand} · {currency}{Number(part.defaultPrice).toLocaleString('en-IN', { maximumFractionDigits: 0 })} each
                      </small>
                    </div>
                  </div>
                  <div className="intake-part-actions">
                    <span className="mono intake-part-line-total">
                      {currency}{lineTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </span>
                    <div className="qty-stepper" role="group" aria-label={`Quantity for ${part.name}`}>
                      <button
                        type="button"
                        aria-label={`Decrease ${part.name}`}
                        onClick={() => changeIntakePartQty(part.id, -1)}
                      >
                        <Minus size={12} />
                      </button>
                      <span className="mono">{quantity}</span>
                      <button
                        type="button"
                        aria-label={`Increase ${part.name}`}
                        onClick={() => changeIntakePartQty(part.id, 1)}
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
            <div className="intake-parts-subtotal">
              <span>Parts Subtotal</span>
              <strong className="mono">
                {currency}{selectedPartsTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </strong>
            </div>
          </div>
        )}

        <button
          type="button"
          className="intake-open-picker-btn"
          onClick={() => {
            setPartBrandFilter('BIKE');
            setShowPartsPicker(true);
          }}
        >
          <Plus size={16} strokeWidth={2.5} />
          {selectedParts.length > 0 ? 'Add More Parts' : 'Add Parts from Catalog'}
        </button>
      </section>

      {/* Standardized Parts Picker Modal Sheet (matches AddPackageModal, smooth native scrolling) */}
      {showPartsPicker && (
        <div className="modal-backdrop" onClick={() => setShowPartsPicker(false)}>
          <div
            className="detail-sheet intake-picker-sheet"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Select parts from catalog"
          >
            <div className="intake-picker-header">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Select Parts</h3>
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>
                    Tap parts to add them to this bike&apos;s bill
                  </div>
                </div>
                <button
                  type="button"
                  className="circle-btn"
                  style={{ width: 38, height: 38, flexShrink: 0 }}
                  onClick={() => setShowPartsPicker(false)}
                  aria-label="Close parts picker"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="pill-input-wrap">
                <Search size={16} className="search-icon" />
                <input
                  className="pill-input search-pill"
                  style={{ height: 42 }}
                  placeholder="Search oil, filter, brake pads..."
                  value={partQuery}
                  onChange={(e) => setPartQuery(e.target.value)}
                />
              </div>

              <div className="chip-row">
                <button
                  type="button"
                  className={`chip ${partBrandFilter === 'BIKE' ? 'active' : ''}`}
                  style={{ height: 32, fontSize: 12, padding: '0 13px' }}
                  onClick={() => setPartBrandFilter('BIKE')}
                >
                  {make} + Universal
                </button>
                <button
                  type="button"
                  className={`chip ${partBrandFilter === 'ALL' ? 'active' : ''}`}
                  style={{ height: 32, fontSize: 12, padding: '0 13px' }}
                  onClick={() => setPartBrandFilter('ALL')}
                >
                  All ({parts.length})
                </button>
                {partFilterBrands.filter((b) => b.toLowerCase() !== make.trim().toLowerCase()).map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={`chip ${partBrandFilter.toLowerCase() === b.toLowerCase() ? 'active' : ''}`}
                    style={{ height: 32, fontSize: 12, padding: '0 13px' }}
                    onClick={() => setPartBrandFilter(b)}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>

            <div className="intake-picker-scroll">
              <div className="intake-parts-group">
                {filteredIntakeParts.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--ink-muted)', textAlign: 'center', padding: '24px 16px' }}>
                    No matching parts found. Try switching to All brands.
                  </div>
                ) : (
                  filteredIntakeParts.map((p) => {
                    const cat = p.category.toUpperCase();
                    const Icon = cat === 'OIL' ? Droplets : cat === 'CONSUMABLE' ? Package : Cog;
                    const chosen = selectedParts.find((x) => x.part.id === p.id);
                    return (
                      <div key={p.id} className={`intake-parts-group-row ${chosen ? 'is-selected' : ''}`}>
                        <div className="intake-part-lead">
                          <div className={`intake-part-icon ${chosen ? 'is-active' : ''}`} aria-hidden="true">
                            <Icon size={16} />
                          </div>
                          <div className="intake-part-meta">
                            <strong>{p.name}</strong>
                            <small>
                              {p.brand} · <span className="mono" style={{ fontWeight: 700, color: 'var(--ink)' }}>{currency}{Number(p.defaultPrice).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                            </small>
                          </div>
                        </div>
                        {chosen ? (
                          <div className="qty-stepper" role="group" aria-label={`Quantity for ${p.name}`}>
                            <button
                              type="button"
                              aria-label={`Decrease ${p.name}`}
                              onClick={() => changeIntakePartQty(p.id, -1)}
                            >
                              <Minus size={12} />
                            </button>
                            <span className="mono">{chosen.quantity}</span>
                            <button
                              type="button"
                              aria-label={`Increase ${p.name}`}
                              onClick={() => changeIntakePartQty(p.id, 1)}
                            >
                              <Plus size={12} />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="part-add-pill"
                            onClick={() => addPartToIntake(p)}
                          >
                            <Plus size={13} />
                            Add
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="sticky-detail-bar">
              <button
                type="button"
                className="btn-primary"
                style={{ flex: 1 }}
                onClick={() => setShowPartsPicker(false)}
              >
                <Check size={16} strokeWidth={2.8} />
                {totalSelectedPartQty > 0
                  ? `Done · ${totalSelectedPartQty} ${totalSelectedPartQty === 1 ? 'item' : 'items'} (${currency}${selectedPartsTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })})`
                  : 'Done'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7. Expected / Approximate Amount (shared via WhatsApp & Live Tracker) */}
      <section className="intake-step-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 15, fontWeight: 800 }}>7. Expected Amount</span>
            <span className="badge badge-muted">Optional</span>
          </div>
          {combinedItemsTotal > 0 && (
            <button
              type="button"
              className="toggle-pill on"
              style={{ height: 28, fontSize: 11 }}
              onClick={() => setEstimatedCostInput(String(Math.round(combinedItemsTotal)))}
            >
              Use {currency}{Math.round(combinedItemsTotal).toLocaleString('en-IN')}
            </button>
          )}
        </div>

        <div className="pill-input-wrap">
          <span
            className="mono"
            style={{ position: 'absolute', left: 16, fontSize: 15, fontWeight: 800, color: 'var(--ink-muted)', pointerEvents: 'none' }}
          >
            {currency}
          </span>
          <input
            className="pill-input mono"
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            style={{ paddingLeft: 34, fontSize: 15, fontWeight: 700 }}
            placeholder={combinedItemsTotal > 0 ? String(Math.round(combinedItemsTotal)) : 'Approx. total (e.g. 1500)'}
            value={estimatedCostInput}
            onChange={(e) => setEstimatedCostInput(e.target.value)}
          />
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', paddingLeft: 4 }}>
          Shared as an approximate estimate on the customer&apos;s WhatsApp link &amp; live tracking page.
        </div>
      </section>

      {/* Sticky Bottom CTA (Mockup #2) */}
      <div className="intake-sticky-bottom">
        <button type="button" className="circle-btn" style={{ width: 48, height: 48 }} onClick={() => setShareWhatsapp((v) => !v)} aria-label="Toggle WhatsApp share">
          <Share2 size={18} color={shareWhatsapp ? 'var(--orange-burnt)' : 'var(--ink-muted)'} />
        </button>
        <button type="submit" className="intake-check-cta" disabled={busy}>
          <CheckCircle2 size={18} />
          {busy
            ? 'Saving...'
            : `${shareWhatsapp ? 'Check In & Share' : 'Check In Bike'}${
                Number(estimatedCostInput) > 0
                  ? ` · Est. ${currency}${Math.round(Number(estimatedCostInput)).toLocaleString('en-IN')}`
                  : combinedItemsTotal > 0
                    ? ` · ${currency}${Math.round(combinedItemsTotal).toLocaleString('en-IN')}`
                    : ''
              }`}
        </button>
      </div>
    </form>
  );
}
