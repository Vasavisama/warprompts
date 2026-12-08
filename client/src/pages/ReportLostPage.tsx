import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Plus, ShieldAlert, Trash2, Upload } from 'lucide-react';
import type { ItemCategory } from '@trace/shared';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { prepareImageForUpload } from '../utils/imageUpload';

const CATEGORIES: Array<{ value: ItemCategory; label: string }> = [
  { value: 'bag', label: 'Bag / Backpack / Laptop Case' },
  { value: 'electronics', label: 'Electronics / Laptop / Earbuds' },
  { value: 'wallet_id', label: 'Wallet / ID / Cardholder' },
  { value: 'keys', label: 'Keys / Keychain' },
  { value: 'accessories', label: 'Accessories / Watch / Glasses' },
  { value: 'clothing', label: 'Clothing / Outerwear' },
  { value: 'documents', label: 'Documents / Notebook' },
  { value: 'other', label: 'Other' },
];

export const ReportLostPage: React.FC = () => {
  const { user, demoModeEnabled, switchDemoPersona } = useApp();
  const navigate = useNavigate();

  const [category, setCategory] = useState<ItemCategory>('bag');
  const [title, setTitle] = useState('');
  const [color, setColor] = useState('');
  const [brand, setBrand] = useState('');
  const [locationName, setLocationName] = useState('');
  const [occurredAt, setOccurredAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [publicDescription, setPublicDescription] = useState('');
  const [distinctivePublicSummary, setDistinctivePublicSummary] = useState('');
  const [privateTraits, setPrivateTraits] = useState<string[]>(['']);
  const [photo, setPhoto] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addTrait = () => {
    if (privateTraits.length < 8) setPrivateTraits([...privateTraits, '']);
  };

  const removeTrait = (idx: number) => {
    if (privateTraits.length > 1) {
      setPrivateTraits(privateTraits.filter((_, i) => i !== idx));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!user) {
      setError('Please select a Demo Persona or sign in first.');
      return;
    }

    const cleanedTraits = privateTraits.map((t) => t.trim()).filter(Boolean);
    if (cleanedTraits.length === 0) {
      setError('Provide at least one private ownership clue to enable secure verification.');
      return;
    }

    setSubmitting(true);
    try {
      const form = new FormData();
      form.append('category', category);
      form.append('title', title);
      form.append('color', color);
      form.append('brand', brand || 'Unknown');
      form.append('locationName', locationName);
      form.append('occurredAt', new Date(occurredAt).toISOString());
      form.append('publicDescription', publicDescription);
      form.append('distinctivePublicSummary', distinctivePublicSummary);
      form.append('privateVerificationTraits', JSON.stringify(cleanedTraits));
      if (photo) {
        const prepared = await prepareImageForUpload(photo);
        form.append('photo', prepared);
      }

      const res = await api.createLostReport(form);
      navigate(`/investigations/${res.investigation.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit lost report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Report a Lost Item</h1>
        <p className="mt-1 text-sm text-slate-400">
          Public characteristics help TRACE locate candidate matches; private ownership clues remain encrypted server-side for verification.
        </p>
      </div>

      {!user && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 text-sm text-amber-200">
          <span>
            {demoModeEnabled
              ? 'Sign in or enter Demo Mode as Claimant (Maya Lin) to submit a lost report.'
              : 'Please sign in to submit a lost report.'}
          </span>
          {demoModeEnabled && (
            <button
              type="button"
              onClick={() => void switchDemoPersona('user_demo_maya')}
              className="command-btn-primary text-xs"
            >
              Switch to Maya Lin
            </button>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3.5 text-sm text-rose-200">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="command-card space-y-4 p-5">
          <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
            <ShieldAlert className="h-4 w-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-white">Public Item Profile</h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lost-category" className="mb-1.5 block text-xs font-medium text-slate-300">
                Category
              </label>
              <select
                id="lost-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ItemCategory)}
                className="command-input"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lost-title" className="mb-1.5 block text-xs font-medium text-slate-300">
                Item Title *
              </label>
              <input
                id="lost-title"
                required
                minLength={3}
                placeholder="e.g. Navy Blue 15-inch Laptop Bag"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="command-input"
              />
            </div>

            <div>
              <label htmlFor="lost-color" className="mb-1.5 block text-xs font-medium text-slate-300">
                Primary Colour *
              </label>
              <input
                id="lost-color"
                required
                placeholder="e.g. Navy Blue"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="command-input"
              />
            </div>

            <div>
              <label htmlFor="lost-brand" className="mb-1.5 block text-xs font-medium text-slate-300">
                Brand (if known)
              </label>
              <input
                id="lost-brand"
                placeholder="e.g. Targus, Apple, Sony"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="command-input"
              />
            </div>

            <div>
              <label htmlFor="lost-location" className="mb-1.5 block text-xs font-medium text-slate-300">
                Last Seen Location *
              </label>
              <input
                id="lost-location"
                required
                placeholder="e.g. North Campus Library"
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                className="command-input"
              />
            </div>

            <div>
              <label htmlFor="lost-time" className="mb-1.5 block text-xs font-medium text-slate-300">
                Approximate Date &amp; Time *
              </label>
              <input
                id="lost-time"
                type="datetime-local"
                required
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
                className="command-input"
              />
            </div>
          </div>

          <div>
            <label htmlFor="lost-description" className="mb-1.5 block text-xs font-medium text-slate-300">
              Public Description *
            </label>
            <textarea
              id="lost-description"
              required
              minLength={10}
              rows={3}
              placeholder="Describe general appearance, size, strap style, and where it was misplaced..."
              value={publicDescription}
              onChange={(e) => setPublicDescription(e.target.value)}
              className="command-input"
            />
          </div>

          <div>
            <label htmlFor="lost-marks" className="mb-1.5 block text-xs font-medium text-slate-300">
              Publicly Visible Distinctive Summary (optional)
            </label>
            <input
              id="lost-marks"
              placeholder="e.g. Silver zipper pulls, reinforced black handle"
              value={distinctivePublicSummary}
              onChange={(e) => setDistinctivePublicSummary(e.target.value)}
              className="command-input"
            />
          </div>

          <div>
            <label htmlFor="lost-photo" className="mb-1.5 block text-xs font-medium text-slate-300">
              Reference Photograph (optional, JPEG/PNG/WebP max 10MB)
            </label>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-700 bg-[#060913] px-4 py-4 text-xs text-slate-400 focus-within:border-cyan-400 focus-within:ring-2 focus-within:ring-cyan-400/50 hover:border-cyan-500/50 hover:text-slate-200">
              <Upload className="h-4 w-4 text-cyan-400" />
              <span>{photo ? `${photo.name} (${Math.round(photo.size / 1024)} KB)` : 'Choose reference photo'}</span>
              <input
                id="lost-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>
        </div>

        {/* Private Verification Clues Vault */}
        <div className="command-card space-y-4 border-amber-500/30 p-5">
          <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-amber-400" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Private Ownership Verification Clues *
                </h2>
                <p className="text-xs text-slate-400">
                  Never shown publicly or in notifications. Used solely by Agent C to verify your claim.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={addTrait}
              className="command-btn-secondary px-2.5 py-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Add Clue
            </button>
          </div>

          <div className="space-y-2.5">
            {privateTraits.map((trait, idx) => (
              <div key={idx} className="flex gap-2">
                <input
                  aria-label={`Private verification clue ${idx + 1}`}
                  required
                  minLength={3}
                  placeholder={
                    idx === 0
                      ? 'e.g. Silver mountain pin tucked inside front zippered pocket'
                      : 'e.g. Spiral notebook with teal NIAT Robotics sticker inside'
                  }
                  value={trait}
                  onChange={(e) => {
                    const copy = [...privateTraits];
                    copy[idx] = e.target.value;
                    setPrivateTraits(copy);
                  }}
                  className="command-input"
                />
                {privateTraits.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove clue ${idx + 1}`}
                    onClick={() => removeTrait(idx)}
                    className="rounded-lg border border-slate-800 px-2.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="command-btn-secondary"
          >
            Cancel
          </button>
          <button type="submit" disabled={submitting || !user} className="command-btn-primary">
            {submitting ? 'Submitting & Indexing...' : 'Submit Lost Report & Launch Investigation'}
          </button>
        </div>
      </form>
    </div>
  );
};
