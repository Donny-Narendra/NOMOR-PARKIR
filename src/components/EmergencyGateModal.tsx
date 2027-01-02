import React, { useEffect, useState } from 'react';
import { AlertTriangle, DoorOpen, ShieldAlert, X } from 'lucide-react';
import { offlineDb } from '../db/offlineDb';
import { api, ApiClientError } from '../lib/api';
import { openEntryGate, openExitGate } from '../services/hardwareBridgeClient';
import {
  GATE_OVERRIDE_REASON_OPTIONS,
  type GateChannel,
  type GateOverrideReasonCategory,
  type ShiftRecord,
} from '../types/domain';

export interface EmergencyGateModalProps {
  channel: GateChannel;
  activeShift: ShiftRecord | null;
  isOnline: boolean;
  onClose: () => void;
  onQueueChanged: () => Promise<void>;
  onCompleted: (result: { ok: boolean; text: string }) => void;
}

export const EmergencyGateModal: React.FC<EmergencyGateModalProps> = ({
  channel,
  activeShift,
  isOnline,
  onClose,
  onQueueChanged,
  onCompleted,
}) => {
  const [reasonCategory, setReasonCategory] = useState<GateOverrideReasonCategory | ''>('');
  const [reasonNotes, setReasonNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isEntry = channel === 'CH1';
  const titleText = isEntry
    ? 'Buka Portal Darurat Masuk (CH1)'
    : 'Buka Portal Darurat Keluar (CH2)';
  const channelLabel = isEntry ? 'Portal Masuk (CH1)' : 'Portal Keluar (CH2)';

  const trimmedNotes = reasonNotes.trim();
  const isLainnyaInvalid = reasonCategory === 'Lainnya' && trimmedNotes.length < 3;
  const canSubmit = reasonCategory !== '' && !isLainnyaInvalid && !isSubmitting;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSubmitting, onClose]);

  const queueOfflineAudit = async (
    auditId: string,
    category: GateOverrideReasonCategory,
    notes: string | undefined
  ): Promise<void> => {
    const createdAt = new Date().toISOString();
    await offlineDb.sync_queue.add({
      idempotencyKey: `gate-override:${auditId}`,
      operation: 'GATE_OVERRIDE',
      payload: {
        id: auditId,
        gate_channel: channel,
        reason_category: category,
        reason_notes: notes,
        shift_id: activeShift?.id ?? null,
        created_at: createdAt,
      },
      createdAt,
    });
    await onQueueChanged();
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (isSubmitting) {
      return;
    }
    if (reasonCategory === '') {
      setSubmitError('Pilih alasan pembukaan portal darurat terlebih dahulu.');
      return;
    }
    if (reasonCategory === 'Lainnya' && trimmedNotes.length < 3) {
      setSubmitError('Catatan tambahan untuk alasan "Lainnya" wajib diisi minimal 3 karakter.');
      return;
    }

    setSubmitError(null);
    setIsSubmitting(true);

    try {
      const gateRes = isEntry ? await openEntryGate() : await openExitGate();
      if (!gateRes.ok) {
        setSubmitError(
          `Portal belum terbuka: ${gateRes.message} Periksa koneksi Local Hardware Bridge dan Arduino.`
        );
        return;
      }

      const auditId = crypto.randomUUID();
      const notesPayload = trimmedNotes.length > 0 ? trimmedNotes : undefined;
      let queuedOffline = false;
      let auditWarning: string | null = null;

      if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        await queueOfflineAudit(auditId, reasonCategory, notesPayload);
        queuedOffline = true;
      } else {
        try {
          await api.audit.logGateOverride({
            id: auditId,
            gate_channel: channel,
            reason_category: reasonCategory,
            reason_notes: notesPayload,
            shift_id: activeShift?.id ?? null,
          });
        } catch (auditErr: unknown) {
          if (
            !(auditErr instanceof ApiClientError) ||
            auditErr.status === 401 ||
            auditErr.status >= 500
          ) {
            await queueOfflineAudit(auditId, reasonCategory, notesPayload);
            queuedOffline = true;
          } else {
            auditWarning = auditErr.message;
          }
        }
      }

      if (auditWarning) {
        onCompleted({
          ok: false,
          text: `${channelLabel} dibuka (${reasonCategory}), namun pencatatan audit ke server gagal: ${auditWarning}`,
        });
      } else if (queuedOffline) {
        onCompleted({
          ok: true,
          text: `${channelLabel} dibuka darurat (${reasonCategory}). Audit GATE_OVERRIDE masuk antrean offline untuk sinkronisasi.`,
        });
      } else {
        onCompleted({
          ok: true,
          text: `${channelLabel} dibuka darurat (${reasonCategory}) dan tercatat permanen di Log Audit.`,
        });
      }
      onClose();
    } catch (err: unknown) {
      const reason =
        err instanceof Error && err.message
          ? err.message
          : 'Gagal menghubungi Local Hardware Bridge.';
      setSubmitError(`Portal belum terbuka: ${reason}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="emergency-gate-modal-title"
    >
      <div className="w-full sm:max-w-md bg-[#FFFFFF] border-t sm:border border-[#E2E8F0] rounded-t-2xl sm:rounded-xl shadow-2xl max-h-[90dvh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-2 sticky top-0 bg-[#FFFFFF]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                isEntry
                  ? 'bg-[#FEF3C7] border-[#D97706]/30 text-[#D97706]'
                  : 'bg-[#FEF2F2] border-[#DC2626]/25 text-[#DC2626]'
              }`}
            >
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="emergency-gate-modal-title"
                className="font-headline text-base font-bold text-[#0F172A] leading-tight"
              >
                {titleText}
              </h3>
              <p className="text-xs text-[#475569]">
                Audit permanen • GATE_OVERRIDE
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Tutup modal buka portal darurat"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-50 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          <div className="p-3 rounded-lg bg-[#FEF3C7] border border-[#D97706]/40 text-xs font-medium text-[#78350F] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#D97706] mt-0.5" />
            <span>
              Tindakan ini akan membuka <strong>{channelLabel}</strong> tanpa transaksi normal dan
              tercatat permanen ke{' '}
              <strong>Log Audit Pengecualian (exception_audit_logs)</strong> untuk ditinjau
              Pengawas/Admin.
            </span>
          </div>

          <fieldset className="space-y-2">
            <legend className="block text-xs font-semibold uppercase tracking-wider text-[#475569] mb-1.5">
              Alasan Wajib <span className="text-[#DC2626]">*</span>
            </legend>
            <div className="space-y-1.5">
              {GATE_OVERRIDE_REASON_OPTIONS.map((option) => {
                const isSelected = reasonCategory === option;
                return (
                  <label
                    key={option}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border text-sm font-medium cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                        : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="gate-override-reason"
                      value={option}
                      checked={isSelected}
                      onChange={() => {
                        setReasonCategory(option);
                        setSubmitError(null);
                      }}
                      className="w-4 h-4 text-[#2563EB] border-[#CBD5E1] focus:ring-[#2563EB]"
                    />
                    <span>{option}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div>
            <label
              htmlFor="emergency-gate-notes"
              className="block text-xs font-semibold uppercase tracking-wider text-[#475569] mb-1.5"
            >
              Catatan Tambahan{' '}
              {reasonCategory === 'Lainnya' ? (
                <span className="text-[#DC2626]">* (min. 3 karakter)</span>
              ) : (
                <span className="text-[#64748B] font-normal normal-case">(opsional)</span>
              )}
            </label>
            <textarea
              id="emergency-gate-notes"
              rows={3}
              maxLength={240}
              value={reasonNotes}
              onChange={(e) => {
                setReasonNotes(e.target.value);
                setSubmitError(null);
              }}
              placeholder={
                reasonCategory === 'Lainnya'
                  ? 'Jelaskan alasan pembukaan portal darurat...'
                  : 'Contoh: Plat nomor / nama petugas lapangan / nomor laporan'
              }
              className="w-full p-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25 focus:border-[#2563EB] resize-none"
            />
            {isLainnyaInvalid && trimmedNotes.length > 0 && (
              <p className="text-[11px] font-semibold text-[#DC2626] mt-1">
                Masukkan minimal 3 karakter catatan untuk alasan &quot;Lainnya&quot;.
              </p>
            )}
          </div>

          {submitError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/35 text-xs font-semibold text-[#991B1B] flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#DC2626] mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="w-full sm:w-auto min-h-[44px] px-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-sm font-semibold text-[#475569] disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className={`w-full sm:flex-1 min-h-[44px] px-4 rounded-lg text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                isEntry
                  ? 'bg-[#D97706] hover:bg-[#B45309]'
                  : 'bg-[#DC2626] hover:bg-[#B91C1C]'
              }`}
            >
              <DoorOpen className="w-4 h-4 shrink-0" />
              <span>
                {isSubmitting ? 'Membuka Portal...' : 'Konfirmasi & Buka Portal'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
