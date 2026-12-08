import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, Sparkles, Upload } from 'lucide-react';
import type { ItemCategory } from '@trace/shared';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import { prepareImageForUpload } from '../utils/imageUpload';

export const ReportFoundPage: React.FC = () => {
  const { user, demoModeEnabled, switchDemoPersona } = useApp();
  const navigate = useNavigate();

  const [category, setCategory] = useState<ItemCategory>('bag');
  const [title, setTitle] = useState('');
  const [color, setColor] = useState('');
  const [brand, setBrand] = useState('');
  const [locationName, setLocationName] = useState('');
  const [custodyLocation, setCustodyLocation] = useState('North Library Security Desk');
  const [foundAt, setFoundAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [description, setDescription] = useState('');
  const [distinctiveMarks, setDistinctiveMarks] = useState('');
  const [unexposedDetails, setUnexposedDetails] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [useDemoSamplePhoto, setUseDemoSamplePhoto] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDemoFoundScenario = async () => {
    if (!user || user.id !== 'user_demo_marcus') {
      await switchDemoPersona('user_demo_marcus');
    }
    setCategory('bag');
    setTitle('Found Navy Blue 15-inch Laptop Bag');
    setColor('Navy Blue');
    setBrand('Targus');
    setLocationName('North Campus Library');
    setCustodyLocation('North Library Security Desk');
    setDescription(
      'Found a navy blue 15-inch padded Targus laptop bag with black shoulder strap near the second floor quiet study tables.',
    );
    setDistinctiveMarks('Black reinforced top handle, silver zipper pulls');
    setUnexposedDetails(
      'Silver mountain enamel pin in front pocket\nSpiral notebook with teal NIAT Robotics sticker\nFrayed dark-grey USB-C cable in side mesh pouch',
    );
    setPhoto(null);
    setUseDemoSamplePhoto(true);
    setPreviewUrl('/api/demo/sample-photo');
  };

  const handleFileChange = (file: File | null) => {
    setPhoto(file);
    setUseDemoSamplePhoto(false);
    if (file) {
      setPreviewUrl(URL.createObjectURL(file));
    } else {
      setPreviewUrl(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!user) {
      setError('Please select a Demo Persona or sign in first.');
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
      form.append('custodyLocation', custodyLocation);
      form.append('foundAt', new Date(foundAt).toISOString());
      form.append('description', description);
      form.append('distinctiveMarks', distinctiveMarks);
      form.append('unexposedVisualDetails', unexposedDetails);
      form.append('useDemoSamplePhoto', String(useDemoSamplePhoto));
      if (photo) {
        const prepared = await prepareImageForUpload(photo);
        form.append('photo', prepared);
      }

      const res = await api.createFoundReport(form);
      navigate(`/investigations/${res.investigation.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit found report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Report a Found Item</h1>
          <p className="mt-1 text-sm text-slate-400">
            Submitting triggers the Investigation Orchestrator: Visual Intelligence → Detective Matching → Claimant Notification.
          </p>
        </div>
        {demoModeEnabled && (
          <button
            type="button"
            onClick={() => void loadDemoFoundScenario()}
            className="command-btn-secondary border-cyan-500/40 text-cyan-300 hover:bg-cyan-950/30"
          >
            <Sparkles className="h-4 w-4" />
            Load Demo Found Blue Laptop Bag
          </button>
        )}
      </div>

      {!user && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 text-sm text-amber-200">
          <span>
            {demoModeEnabled
              ? 'Sign in or enter Demo Mode as Finder (Marcus Vance) to submit a found report.'
              : 'Please sign in to submit a found report.'}
          </span>
          {demoModeEnabled && (
            <button
              type="button"
              onClick={() => void switchDemoPersona('user_demo_marcus')}
              className="command-btn-primary text-xs"
            >
              Switch to Marcus Vance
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
        {/* Photograph Upload */}
        <div className="command-card space-y-4 p-5">
          <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
            <Camera className="h-4 w-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-white">Item Photograph (Visual Intelligence Input)</h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label
              htmlFor="found-photo"
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-700 bg-[#060913] p-6 text-center text-xs text-slate-400 focus-within:border-cyan-400 focus-within:ring-2 focus-within:ring-cyan-400/50 hover:border-cyan-500/50 hover:text-slate-200"
            >
              <Upload className="h-6 w-6 text-cyan-400" />
              <span className="font-medium text-slate-200">
                {photo
                  ? photo.name
                  : useDemoSamplePhoto
                    ? 'Demo Sample Photo Attached (Blue Laptop Bag)'
                    : 'Upload JPEG, PNG, or WebP (max 10MB)'}
              </span>
              <span className="text-[11px] text-slate-500">EXIF metadata is stripped server-side</span>
              <input
                id="found-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
              />
            </label>

            <div className="flex min-h-[140px] items-center justify-center overflow-hidden rounded-lg border border-slate-800 bg-[#060913]">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Found item preview"
                  className="max-h-44 w-full object-contain"
                />
              ) : (
                <span className="text-xs text-slate-600">No photograph selected</span>
              )}
            </div>
          </div>
        </div>

        <div className="command-card space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="found-category" className="mb-1.5 block text-xs font-medium text-slate-300">
                Category
              </label>
              <select
                id="found-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ItemCategory)}
                className="command-input"
              >
                <option value="bag">Bag / Backpack / Laptop Case</option>
                <option value="electronics">Electronics</option>
                <option value="wallet_id">Wallet / ID</option>
                <option value="keys">Keys</option>
                <option value="accessories">Accessories</option>
                <option value="clothing">Clothing</option>
                <option value="documents">Documents</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div>
              <label htmlFor="found-title" className="mb-1.5 block text-xs font-medium text-slate-300">
                Item Title *
              </label>
              <input
                id="found-title"
                required
                minLength={3}
                placeholder="e.g. Found Navy Blue Laptop Bag"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="command-input"
              />
            </div>

            <div>
              <label htmlFor="found-color" className="mb-1.5 block text-xs font-medium text-slate-300">
                Observed Colour *
              </label>
              <input
                id="found-color"
                required
                placeholder="e.g. Navy Blue"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="command-input"
              />
            </div>

            <div>
              <label htmlFor="found-brand" className="mb-1.5 block text-xs font-medium text-slate-300">
                Visible Brand
              </label>
              <input
                id="found-brand"
                placeholder="e.g. Targus or Unknown"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="command-input"
              />
            </div>

            <div>
              <label htmlFor="found-location" className="mb-1.5 block text-xs font-medium text-slate-300">
                Found Location *
              </label>
              <input
                id="found-location"
                required
                placeholder="e.g. North Campus Library"
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                className="command-input"
              />
            </div>

            <div>
              <label htmlFor="found-custody" className="mb-1.5 block text-xs font-medium text-slate-300">
                Custody / Turn-in Location *
              </label>
              <input
                id="found-custody"
                required
                value={custodyLocation}
                onChange={(e) => setCustodyLocation(e.target.value)}
                className="command-input"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="found-time" className="mb-1.5 block text-xs font-medium text-slate-300">
                Found Date &amp; Time *
              </label>
              <input
                id="found-time"
                type="datetime-local"
                required
                value={foundAt}
                onChange={(e) => setFoundAt(e.target.value)}
                className="command-input"
              />
            </div>
          </div>

          <div>
            <label htmlFor="found-description" className="mb-1.5 block text-xs font-medium text-slate-300">
              Observed Description *
            </label>
            <textarea
              id="found-description"
              required
              minLength={10}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe external appearance, condition, and where it was found..."
              className="command-input"
            />
          </div>

          <div>
            <label htmlFor="found-marks" className="mb-1.5 block text-xs font-medium text-slate-300">
              Distinctive External Markings
            </label>
            <input
              id="found-marks"
              value={distinctiveMarks}
              onChange={(e) => setDistinctiveMarks(e.target.value)}
              placeholder="e.g. Silver zipper pulls, minor corner scuff"
              className="command-input"
            />
          </div>

          <div>
            <label htmlFor="found-unexposed" className="mb-1.5 block text-xs font-medium text-amber-300">
              Withheld / Interior Details (Optional — hidden from claimants for verification)
            </label>
            <textarea
              id="found-unexposed"
              rows={2}
              value={unexposedDetails}
              onChange={(e) => setUnexposedDetails(e.target.value)}
              placeholder="One detail per line (e.g. interior items or hidden pocket contents)"
              className="command-input border-amber-500/30"
            />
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
            {submitting ? 'Running Investigation Agents...' : 'Submit Found Item & Run AI Investigation'}
          </button>
        </div>
      </form>
    </div>
  );
};
