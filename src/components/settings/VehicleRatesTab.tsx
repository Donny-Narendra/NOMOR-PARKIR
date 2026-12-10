import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Edit3, Plus, Save, ShieldAlert, X } from 'lucide-react';
import { api, ApiClientError } from '../../lib/api';
import { cacheVehiclesToIndexedDb, upsertCachedVehicle } from '../../lib/vehicleCache';
import type { UserRole, VehicleType } from '../../types/domain';
import {
  loadCachedLostTicketFine,
  MAX_LOST_TICKET_FINE,
  saveCachedLostTicketFine,
} from '../../utils/dispenserConfig';

interface VehicleRatesTabProps {
  userRole: UserRole;
}

interface VehicleFormState {
  name: string;
  flatRate: string;
  shortcutKey: string;
  isActive: boolean;
}

const EMPTY_FORM: VehicleFormState = {
  name: '',
  flatRate: '',
  shortcutKey: '',
  isActive: true,
};

function formatRupiah(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

export const VehicleRatesTab: React.FC<VehicleRatesTabProps> = ({ userRole }) => {
  const isAdmin = userRole === 'ADMIN';
  const [vehicles, setVehicles] = useState<VehicleType[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingVehicle, setEditingVehicle] = useState<VehicleType | null>(null);
  const [form, setForm] = useState<VehicleFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Kartu Denda Karcis Hilang (khusus ADMIN)
  const [lostTicketFineInput, setLostTicketFineInput] = useState<string>(() =>
    String(loadCachedLostTicketFine())
  );
  const [isLoadingFine, setIsLoadingFine] = useState<boolean>(isAdmin);
  const [isSavingFine, setIsSavingFine] = useState<boolean>(false);
  const [fineFeedback, setFineFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadVehicles = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await api.vehicles.list();
      setVehicles(data.vehicles);
      await cacheVehiclesToIndexedDb(data.vehicles);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Gagal memuat master tarif kendaraan.'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVehicles();
  }, [loadVehicles]);

  useEffect(() => {
    if (!isAdmin) {
      setIsLoadingFine(false);
      return;
    }

    let active = true;
    const loadFineSetting = async (): Promise<void> => {
      setIsLoadingFine(true);
      try {
        const res = await api.settings.get();
        saveCachedLostTicketFine(res.lost_ticket_fine);
        if (active) {
          setLostTicketFineInput(String(res.lost_ticket_fine));
        }
      } catch {
        if (active) {
          setLostTicketFineInput(String(loadCachedLostTicketFine()));
        }
      } finally {
        if (active) {
          setIsLoadingFine(false);
        }
      }
    };

    void loadFineSetting();
    return () => {
      active = false;
    };
  }, [isAdmin]);

  const handleSaveLostTicketFine = async (
    e: React.FormEvent<HTMLFormElement>
  ): Promise<void> => {
    e.preventDefault();
    if (!isAdmin) return;

    setFineFeedback(null);
    const trimmed = lostTicketFineInput.trim();
    const parsedFine = trimmed === '' ? 0 : Number(trimmed);

    if (
      !Number.isInteger(parsedFine) ||
      parsedFine < 0 ||
      parsedFine > MAX_LOST_TICKET_FINE
    ) {
      setFineFeedback({
        ok: false,
        text: 'Nominal denda harus berupa bilangan bulat antara Rp 0 hingga Rp 10.000.000.',
      });
      return;
    }

    setIsSavingFine(true);
    try {
      const updated = await api.settings.update({ lost_ticket_fine: parsedFine });
      saveCachedLostTicketFine(updated.lost_ticket_fine);
      setLostTicketFineInput(String(updated.lost_ticket_fine));
      setFineFeedback({
        ok: true,
        text:
          updated.lost_ticket_fine > 0
            ? `Tarif denda karcis hilang disimpan: ${formatRupiah(updated.lost_ticket_fine)}.`
            : 'Tarif denda karcis hilang diset ke Rp 0 (tanpa denda tambahan).',
      });
    } catch (err) {
      setFineFeedback({
        ok: false,
        text:
          err instanceof ApiClientError
            ? err.message
            : 'Gagal menyimpan tarif denda karcis hilang.',
      });
    } finally {
      setIsSavingFine(false);
    }
  };

  const openCreateModal = (): void => {
    setEditingVehicle(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (vehicle: VehicleType): void => {
    setEditingVehicle(vehicle);
    setForm({
      name: vehicle.name,
      flatRate: String(vehicle.flat_rate),
      shortcutKey: vehicle.shortcut_key,
      isActive: vehicle.is_active === 1,
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleToggleActive = async (vehicle: VehicleType): Promise<void> => {
    if (!isAdmin) return;
    setErrorMessage(null);
    try {
      const nextActive = vehicle.is_active === 1 ? 0 : 1;
      const { vehicle: updated } = await api.vehicles.update(vehicle.id, {
        name: vehicle.name,
        flat_rate: vehicle.flat_rate,
        shortcut_key: vehicle.shortcut_key,
        is_active: nextActive,
      });
      await upsertCachedVehicle(updated);
      setVehicles((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Gagal memperbarui status kendaraan.'
      );
    }
  };

  const handleSave = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setFormError(null);

    const name = form.name.trim();
    const shortcutKey = form.shortcutKey.trim();
    const flatRate = Number.parseInt(form.flatRate, 10);

    if (!name) {
      setFormError('Nama jenis kendaraan wajib diisi.');
      return;
    }
    if (!Number.isFinite(flatRate) || flatRate < 0) {
      setFormError('Tarif flat harus berupa angka >= 0.');
      return;
    }
    if (!shortcutKey || shortcutKey.length > 4) {
      setFormError('Shortcut keyboard wajib diisi (maks 4 karakter).');
      return;
    }

    setIsSaving(true);
    try {
      if (editingVehicle) {
        const { vehicle: updated } = await api.vehicles.update(editingVehicle.id, {
          name,
          flat_rate: flatRate,
          shortcut_key: shortcutKey,
          is_active: form.isActive ? 1 : 0,
        });
        await upsertCachedVehicle(updated);
        setVehicles((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
      } else {
        const { vehicle: created } = await api.vehicles.create({
          name,
          flat_rate: flatRate,
          shortcut_key: shortcutKey,
          is_active: form.isActive ? 1 : 0,
        });
        await upsertCachedVehicle(created);
        setVehicles((prev) => [...prev, created]);
      }
      setIsModalOpen(false);
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Gagal menyimpan data tarif.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden">
      {/* Header Section */}
      <div className="px-6 py-5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-headline text-lg font-bold text-[#0F172A]">
            Master Tarif Kendaraan
          </h2>
          <p className="text-sm text-[#475569] mt-0.5">
            Atur jenis kendaraan, tarif flat wisata, dan tombol shortcut pos parkir.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[44px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Jenis Kendaraan</span>
          </button>
        )}
      </div>

      {errorMessage && (
        <div className="mx-6 mt-4 p-3 rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2] text-sm font-medium text-[#991B1B]">
          {errorMessage}
        </div>
      )}

      {/* Mobile Card List (< md) */}
      <div className="md:hidden divide-y divide-[#E2E8F0]">
        {isLoading ? (
          <div className="p-6 text-center text-sm text-[#475569]">
            Memuat daftar tarif kendaraan...
          </div>
        ) : vehicles.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#475569]">
            Belum ada data jenis kendaraan.
          </div>
        ) : (
          vehicles.map((vehicle) => {
            const active = vehicle.is_active === 1;
            return (
              <div key={vehicle.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded border border-[#E2E8F0] bg-[#F8FAFC] font-mono-tabular font-bold text-xs text-[#0F172A]">
                        {vehicle.shortcut_key}
                      </span>
                      <span className="text-sm font-bold text-[#0F172A]">{vehicle.name}</span>
                    </div>
                    <p className="font-mono-tabular text-base font-extrabold text-[#2563EB] mt-1">
                      {formatRupiah(vehicle.flat_rate)}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={active}
                    disabled={!isAdmin}
                    onClick={() => void handleToggleActive(vehicle)}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                      active
                        ? 'bg-[#16A34A] border-[#16A34A]'
                        : 'bg-[#CBD5E1] border-[#94A3B8]'
                    } ${isAdmin ? 'cursor-pointer' : 'cursor-default opacity-80'}`}
                    aria-label={`Status ${vehicle.name}: ${active ? 'Aktif' : 'Nonaktif'}`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        active ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => openEditModal(vehicle)}
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A] text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Edit3 className="w-4 h-4 text-[#475569]" />
                    <span>Edit Tarif</span>
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Desktop & Tablet Table (md:) */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold uppercase tracking-wider text-[#475569]">
              <th className="py-3.5 px-6">Shortcut Keyboard</th>
              <th className="py-3.5 px-6">Nama Jenis Kendaraan</th>
              <th className="py-3.5 px-6">Tarif Flat (Rp)</th>
              <th className="py-3.5 px-6">Status</th>
              {isAdmin && <th className="py-3.5 px-6 text-right">Aksi</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0] text-sm">
            {isLoading ? (
              <tr>
                <td colSpan={isAdmin ? 5 : 4} className="py-8 px-6 text-center text-[#475569]">
                  Memuat daftar tarif kendaraan...
                </td>
              </tr>
            ) : vehicles.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 5 : 4} className="py-8 px-6 text-center text-[#475569]">
                  Belum ada data jenis kendaraan.
                </td>
              </tr>
            ) : (
              vehicles.map((vehicle) => {
                const active = vehicle.is_active === 1;
                return (
                  <tr key={vehicle.id} className="hover:bg-[#F8FAFC]/80 transition-colors">
                    <td className="py-3.5 px-6">
                      <span className="inline-flex items-center justify-center min-w-[34px] h-8 px-2.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] font-mono-tabular font-bold text-sm text-[#0F172A]">
                        {vehicle.shortcut_key}
                      </span>
                    </td>
                    <td className="py-3.5 px-6 font-semibold text-[#0F172A]">{vehicle.name}</td>
                    <td className="py-3.5 px-6 font-mono-tabular font-bold text-[#0F172A]">
                      {formatRupiah(vehicle.flat_rate)}
                    </td>
                    <td className="py-3.5 px-6">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={active}
                        disabled={!isAdmin}
                        onClick={() => void handleToggleActive(vehicle)}
                        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                          active
                            ? 'bg-[#16A34A] border-[#16A34A]'
                            : 'bg-[#CBD5E1] border-[#94A3B8]'
                        } ${isAdmin ? 'cursor-pointer' : 'cursor-default opacity-80'}`}
                        aria-label={`Status ${vehicle.name}: ${active ? 'Aktif' : 'Nonaktif'}`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                            active ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </td>
                    {isAdmin && (
                      <td className="py-3.5 px-6 text-right">
                        <button
                          type="button"
                          onClick={() => openEditModal(vehicle)}
                          className="min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Edit3 className="w-4 h-4 text-[#475569]" />
                          <span>Edit</span>
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Tambah / Edit */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="vehicle-modal-title"
        >
          <div className="w-full max-w-md bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg shadow-lg overflow-hidden max-h-[90dvh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
              <h3 id="vehicle-modal-title" className="font-headline text-lg font-bold text-[#0F172A]">
                {editingVehicle ? 'Edit Jenis Kendaraan' : 'Tambah Jenis Kendaraan'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Tutup modal"
                className="p-2 rounded-lg text-[#475569] hover:bg-[#F8FAFC]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form className="p-6 space-y-4" onSubmit={(e) => void handleSave(e)}>
              {formError && (
                <div className="p-3 rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2] text-sm font-medium text-[#991B1B]">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-sm font-semibold text-[#0F172A] mb-1.5" htmlFor="v-name">
                  Nama Jenis Kendaraan
                </label>
                <input
                  id="v-name"
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="Contoh: Mobil Pribadi"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-[#0F172A] mb-1.5" htmlFor="v-rate">
                    Tarif Flat (Rp)
                  </label>
                  <input
                    id="v-rate"
                    type="number"
                    min={0}
                    step={500}
                    value={form.flatRate}
                    onChange={(e) => setForm((prev) => ({ ...prev, flatRate: e.target.value }))}
                    placeholder="5000"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] font-mono-tabular text-sm font-bold text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[#0F172A] mb-1.5" htmlFor="v-key">
                    Shortcut Keyboard
                  </label>
                  <input
                    id="v-key"
                    type="text"
                    maxLength={4}
                    value={form.shortcutKey}
                    onChange={(e) => setForm((prev) => ({ ...prev, shortcutKey: e.target.value }))}
                    placeholder="2"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] font-mono-tabular text-sm font-bold text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm font-medium text-[#0F172A] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                  className="w-4 h-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
                />
                <span>Status Aktif</span>
              </label>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="min-h-[44px] px-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-sm font-semibold text-[#475569] hover:bg-[#F8FAFC]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="min-h-[44px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold disabled:opacity-60"
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>

      {/* Kartu Ringkas: Tarif Denda Karcis Hilang (Khusus ADMIN) */}
      {isAdmin && (
        <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#FFFBEB] border border-[#D97706]/30 flex items-center justify-center text-[#B45309] shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-headline text-base font-bold text-[#0F172A]">
                Tarif Denda Karcis Hilang (Rp)
              </h3>
              <p className="text-xs sm:text-sm text-[#475569] mt-0.5">
                Denda tambahan global saat petugas memproses karcis hilang setelah verifikasi STNK &amp; KTP/SIM.
              </p>
            </div>
          </div>

          {fineFeedback && (
            <div
              className={`mt-4 p-3 rounded-lg border text-xs sm:text-sm font-medium flex items-center gap-2 ${
                fineFeedback.ok
                  ? 'border-[#16A34A]/30 bg-[#F0FDF4] text-[#15803D]'
                  : 'border-[#DC2626]/30 bg-[#FEF2F2] text-[#991B1B]'
              }`}
            >
              {fineFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{fineFeedback.text}</span>
            </div>
          )}

          <form
            onSubmit={(e) => void handleSaveLostTicketFine(e)}
            className="mt-4 flex flex-col sm:flex-row sm:items-end gap-3"
          >
            <div className="flex-1 min-w-0 sm:max-w-xs">
              <label
                htmlFor="lost-ticket-fine-rate-tab"
                className="block text-xs font-semibold uppercase tracking-wider text-[#475569] mb-1.5"
              >
                Nominal Denda (Rp)
              </label>
              <input
                id="lost-ticket-fine-rate-tab"
                type="number"
                min={0}
                max={MAX_LOST_TICKET_FINE}
                step={1000}
                inputMode="numeric"
                disabled={isLoadingFine || isSavingFine}
                value={lostTicketFineInput}
                onChange={(e) => {
                  setLostTicketFineInput(e.target.value);
                  setFineFeedback(null);
                }}
                placeholder="0"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] font-mono-tabular text-sm font-bold text-[#0F172A] focus:outline-none focus:border-[#2563EB] disabled:bg-[#F8FAFC]"
              />
            </div>

            <button
              type="submit"
              disabled={isLoadingFine || isSavingFine}
              className="w-full sm:w-auto min-h-[44px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{isSavingFine ? 'Menyimpan...' : 'Simpan'}</span>
            </button>
          </form>
        </section>
      )}
    </div>
  );
};
