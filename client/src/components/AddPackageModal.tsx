import { useMemo, useState, type FormEvent } from 'react';
import { Check, Cog, Droplets, Minus, Package, Plus, Search, Trash2, Wrench, X } from 'lucide-react';
import { createPackage, type PackageDto, type PartDto } from '../net/motoNet';

export interface DraftPkgItem {
  partItemId?: string | null;
  itemType: 'PART' | 'LABOR';
  label: string;
  unitPrice: number;
  quantity: number;
}

interface AddPackageModalProps {
  token: string;
  parts: PartDto[];
  brands: string[];
  currency: string;
  onClose: () => void;
  onCreated: (pkg: PackageDto) => void;
}

export function AddPackageModal({ token, parts, brands, currency, onClose, onCreated }: AddPackageModalProps) {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('UNIVERSAL');
  const [desc, setDesc] = useState('');
  const [items, setItems] = useState<DraftPkgItem[]>([]);

  const [partQuery, setPartQuery] = useState('');
  const [partBrand, setPartBrand] = useState('ALL');
  const [laborLabel, setLaborLabel] = useState('Service Labor');
  const [laborPrice, setLaborPrice] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = useMemo(
    () => items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0),
    [items]
  );

  const filteredParts = useMemo(() => {
    const q = partQuery.trim().toLowerCase();
    return parts.filter((p) => {
      const b = partBrand === 'ALL' || p.brand.toLowerCase() === partBrand.toLowerCase() || p.brand === 'UNIVERSAL';
      const m = !q || p.name.toLowerCase().includes(q) || p.brand.toLowerCase().includes(q);
      return b && m;
    });
  }, [parts, partBrand, partQuery]);

  function qtyOfPart(partId: string): number {
    return items.find((i) => i.partItemId === partId)?.quantity ?? 0;
  }

  function addPart(part: PartDto) {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.partItemId === part.id);
      if (idx === -1) {
        return [
          ...prev,
          {
            partItemId: part.id,
            itemType: 'PART',
            label: part.name,
            unitPrice: Number(part.defaultPrice),
            quantity: 1,
          },
        ];
      }
      const next = [...prev];
      next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
      return next;
    });
  }

  function changeItemQty(idx: number, delta: number) {
    setItems((prev) => {
      const next = [...prev];
      const nextQty = next[idx].quantity + delta;
      if (nextQty <= 0) return prev.filter((_, i) => i !== idx);
      next[idx] = { ...next[idx], quantity: nextQty };
      return next;
    });
  }

  function addLabor() {
    const price = Number(laborPrice);
    if (!laborLabel.trim() || !Number.isFinite(price) || price <= 0) {
      setError('Enter labor label and valid amount.');
      return;
    }
    setError(null);
    setItems((prev) => [
      ...prev,
      { itemType: 'LABOR', label: laborLabel.trim(), unitPrice: price, quantity: 1 },
    ]);
    setLaborPrice('');
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError('Enter a package name.');
      return;
    }
    if (items.length === 0) {
      setError('Add at least one part or labor charge.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await createPackage(token, {
        name: name.trim(),
        brand,
        description: desc.trim() || undefined,
        items,
      });
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save package.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="detail-sheet" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
        <div className="detail-scroll" style={{ gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>New Service Package</h3>
              <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>
                Bundle common parts &amp; labor for 1-tap billing
              </div>
            </div>
            <button type="button" className="circle-btn" style={{ width: 38, height: 38 }} onClick={onClose} aria-label="Close">
              <X size={16} />
            </button>
          </div>

          {error && (
            <div className="error-banner" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => setError(null)}><X size={15} /></button>
            </div>
          )}

          {/* Section 1: Package Details */}
          <div className="part-edit-drawer" style={{ gap: 10 }}>
            <div className="field-group">
              <label>Package Name</label>
              <input
                className="pill-input"
                style={{ background: '#fff' }}
                placeholder="e.g., General Service, Full Brake Kit"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="field-group">
              <label>Brand</label>
              <div className="chip-row">
                {['UNIVERSAL', ...brands].map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={`chip ${brand === b ? 'active' : ''}`}
                    style={{ height: 34, fontSize: 12 }}
                    onClick={() => setBrand(b)}
                  >
                    {b === 'UNIVERSAL' ? 'Universal' : b}
                  </button>
                ))}
              </div>
            </div>
            <input
              className="pill-input"
              style={{ background: '#fff', height: 42, fontSize: 13 }}
              placeholder="Short description (optional)"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
            />
          </div>

          {/* Section 2: Selected Items Summary (with - / + steppers) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13, fontWeight: 800 }}>Included Items ({items.length})</span>
              <span className="mono" style={{ fontSize: 14, fontWeight: 800, color: 'var(--orange-burnt)' }}>
                {currency}{total.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </span>
            </div>
            {items.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--ink-muted)', background: 'var(--tile)', padding: '12px 14px', borderRadius: 14 }}>
                No items yet — add labor or tap parts below.
              </div>
            ) : (
              <div className="check-notes-list">
                {items.map((it, idx) => (
                  <div key={`${it.label}-${idx}`} className="check-note-row" style={{ background: '#fff' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span className={`badge ${it.itemType === 'LABOR' ? 'badge-amber-soft' : 'badge-muted'}`} style={{ fontSize: 10 }}>
                        {it.itemType}
                      </span>
                      <span style={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {it.label}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <button type="button" className="icon-btn" style={{ width: 26, height: 26, borderRadius: 8 }} onClick={() => changeItemQty(idx, -1)} aria-label="Decrease quantity">
                        <Minus size={12} />
                      </button>
                      <span className="mono" style={{ fontSize: 12, fontWeight: 800, minWidth: 16, textAlign: 'center' }}>{it.quantity}</span>
                      <button type="button" className="icon-btn" style={{ width: 26, height: 26, borderRadius: 8 }} onClick={() => changeItemQty(idx, 1)} aria-label="Increase quantity">
                        <Plus size={12} />
                      </button>
                      <span className="mono" style={{ fontSize: 13, fontWeight: 800, minWidth: 52, textAlign: 'right' }}>
                        {currency}{(it.unitPrice * it.quantity).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                      </span>
                      <button type="button" className="icon-btn" style={{ width: 26, height: 26, borderRadius: 8 }} onClick={() => changeItemQty(idx, -it.quantity)} aria-label={`Remove ${it.label}`}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section 3: Add Labor */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 13, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Wrench size={14} color="var(--orange-burnt)" /> Add Labor Charge
            </span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 96px auto', gap: 8 }}>
              <input className="pill-input" style={{ height: 42 }} placeholder="Service Labor" value={laborLabel} onChange={(e) => setLaborLabel(e.target.value)} />
              <input className="pill-input mono" style={{ height: 42 }} type="number" placeholder={currency} value={laborPrice} onChange={(e) => setLaborPrice(e.target.value)} />
              <button type="button" className="check-add-btn" style={{ height: 42, padding: '0 14px', fontSize: 12 }} onClick={addLabor}>
                <Plus size={14} /> Add
              </button>
            </div>
          </div>

          {/* Section 4: Searchable Parts Picker */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 800 }}>Pick Parts from Catalog</span>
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
              {['ALL', ...brands, 'UNIVERSAL'].map((b) => (
                <button
                  key={b}
                  type="button"
                  className={`chip ${partBrand.toLowerCase() === b.toLowerCase() ? 'active' : ''}`}
                  style={{ height: 32, fontSize: 12, padding: '0 12px' }}
                  onClick={() => setPartBrand(b)}
                >
                  {b === 'ALL' ? 'All' : b === 'UNIVERSAL' ? 'Universal' : b}
                </button>
              ))}
            </div>
            <div className="catalog-list" style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', boxShadow: 'none' }}>
              {filteredParts.map((pt) => {
                const cat = pt.category.toUpperCase();
                const Icon = cat === 'OIL' ? Droplets : cat === 'CONSUMABLE' ? Package : Cog;
                const q = qtyOfPart(pt.id);
                return (
                  <div key={pt.id} className="catalog-row" style={{ padding: '10px 12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <div className="part-cat-icon" style={{ width: 34, height: 34, borderRadius: 11, background: 'var(--tile)', color: 'var(--ink)' }}>
                        <Icon size={16} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pt.name}</div>
                        <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                          {pt.brand} · <span className="mono">{currency}{Number(pt.defaultPrice).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`part-add-pill ${q > 0 ? 'added' : ''}`}
                      style={{ height: 32, padding: '0 12px', fontSize: 11, flexShrink: 0 }}
                      onClick={() => addPart(pt)}
                    >
                      {q > 0 ? <Check size={12} /> : <Plus size={12} />}
                      {q > 0 ? `Added ×${q}` : 'Add'}
                    </button>
                  </div>
                );
              })}
              {filteredParts.length === 0 && (
                <div style={{ padding: 18, textAlign: 'center', fontSize: 12, color: 'var(--ink-muted)' }}>
                  No matching parts found.
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="sticky-detail-bar">
          <button type="submit" className="btn-primary" style={{ flex: 1 }} disabled={busy}>
            {busy ? 'Saving...' : `Save Package · ${currency}${total.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}
          </button>
        </div>
      </form>
    </div>
  );
}
