import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, Plus, ShieldAlert, X } from 'lucide-react';
import { api, ApiClientError } from '../../lib/api';
import type { UserPublic, UserRole } from '../../types/domain';

interface UsersTabProps {
  currentUserRole: UserRole;
}

interface UserFormState {
  username: string;
  fullName: string;
  role: UserRole;
  password: string;
  isActive: boolean;
}

const EMPTY_FORM: UserFormState = {
  username: '',
  fullName: '',
  role: 'PETUGAS',
  password: '',
  isActive: true,
};

function getRoleBadgeClass(role: UserRole): string {
  switch (role) {
    case 'ADMIN':
      return 'bg-[#EFF6FF] text-[#1E3A8A] border-[#2563EB]/30';
    case 'PENGAWAS':
      return 'bg-[#F3E8FF] text-[#5B21B6] border-[#7C3AED]/30';
    case 'PETUGAS':
      return 'bg-[#F1F5F9] text-[#0F172A] border-[#CBD5E1]';
  }
}

export const UsersTab: React.FC<UsersTabProps> = ({ currentUserRole }) => {
  const isAdmin = currentUserRole === 'ADMIN';
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingUser, setEditingUser] = useState<UserPublic | null>(null);
  const [form, setForm] = useState<UserFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await api.users.list();
      setUsers(data.users);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Gagal memuat daftar pengguna.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  if (!isAdmin) {
    return (
      <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-6 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
        <div>
          <h2 className="font-headline text-base font-bold text-[#0F172A]">
            Akses Terbatas (Khusus Administrator)
          </h2>
          <p className="text-sm text-[#475569] mt-1">
            Hanya akun dengan role <span className="font-semibold text-[#0F172A]">ADMIN</span> yang
            dapat mengelola pengguna dan hak akses sistem.
          </p>
        </div>
      </section>
    );
  }

  const openCreateModal = (): void => {
    setEditingUser(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (user: UserPublic): void => {
    setEditingUser(user);
    setForm({
      username: user.username,
      fullName: user.full_name,
      role: user.role,
      password: '',
      isActive: user.is_active === 1,
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleToggleActive = async (user: UserPublic): Promise<void> => {
    setErrorMessage(null);
    try {
      const nextActive = user.is_active === 1 ? 0 : 1;
      const { user: updated } = await api.users.update(user.id, {
        full_name: user.full_name,
        role: user.role,
        is_active: nextActive,
      });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'Gagal memperbarui status pengguna.'
      );
    }
  };

  const handleSave = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setFormError(null);

    const username = form.username.trim().toLowerCase();
    const fullName = form.fullName.trim();

    if (!editingUser && username.length < 3) {
      setFormError('Username minimal 3 karakter.');
      return;
    }
    if (!fullName) {
      setFormError('Nama lengkap wajib diisi.');
      return;
    }
    if (!editingUser && form.password.length < 6) {
      setFormError('Password minimal 6 karakter.');
      return;
    }
    if (editingUser && form.password.length > 0 && form.password.length < 6) {
      setFormError('Password baru minimal 6 karakter.');
      return;
    }

    setIsSaving(true);
    try {
      if (editingUser) {
        const { user: updated } = await api.users.update(editingUser.id, {
          full_name: fullName,
          role: form.role,
          is_active: form.isActive ? 1 : 0,
          ...(form.password.length > 0 ? { password: form.password } : {}),
        });
        setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      } else {
        const { user: created } = await api.users.create({
          username,
          password: form.password,
          full_name: fullName,
          role: form.role,
          is_active: form.isActive ? 1 : 0,
        });
        setUsers((prev) => [...prev, created]);
      }
      setIsModalOpen(false);
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Gagal menyimpan pengguna.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden">
      <div className="px-6 py-5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-headline text-lg font-bold text-[#0F172A]">Manajemen Pengguna</h2>
          <p className="text-sm text-[#475569] mt-0.5">
            Kelola akun petugas pos, pengawas rekonsiliasi, dan administrator.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[44px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah Pengguna</span>
        </button>
      </div>

      {errorMessage && (
        <div className="mx-6 mt-4 p-3 rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2] text-sm font-medium text-[#991B1B]">
          {errorMessage}
        </div>
      )}

      {/* Mobile Card List (< md) */}
      <div className="md:hidden divide-y divide-[#E2E8F0]">
        {isLoading ? (
          <div className="p-6 text-center text-sm text-[#475569]">Memuat daftar pengguna...</div>
        ) : users.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#475569]">Belum ada data pengguna.</div>
        ) : (
          users.map((u) => {
            const active = u.is_active === 1;
            return (
              <div key={u.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0F172A] truncate">{u.full_name}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="font-mono-tabular text-xs font-semibold text-[#475569]">
                        @{u.username}
                      </span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${getRoleBadgeClass(
                          u.role
                        )}`}
                      >
                        {u.role}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={active}
                    onClick={() => void handleToggleActive(u)}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#16A34A] border-[#16A34A]'
                        : 'bg-[#CBD5E1] border-[#94A3B8]'
                    }`}
                    aria-label={`Status ${u.username}: ${active ? 'Aktif' : 'Nonaktif'}`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        active ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => openEditModal(u)}
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A] text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Edit3 className="w-4 h-4 text-[#475569]" />
                  <span>Edit Pengguna</span>
                </button>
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
              <th className="py-3.5 px-6">Username</th>
              <th className="py-3.5 px-6">Nama Lengkap</th>
              <th className="py-3.5 px-6">Role</th>
              <th className="py-3.5 px-6">Status</th>
              <th className="py-3.5 px-6 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0] text-sm">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="py-8 px-6 text-center text-[#475569]">
                  Memuat daftar pengguna...
                </td>
              </tr>
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 px-6 text-center text-[#475569]">
                  Belum ada data pengguna.
                </td>
              </tr>
            ) : (
              users.map((u) => {
                const active = u.is_active === 1;
                return (
                  <tr key={u.id} className="hover:bg-[#F8FAFC]/80 transition-colors">
                    <td className="py-3.5 px-6 font-mono-tabular font-semibold text-[#0F172A]">
                      {u.username}
                    </td>
                    <td className="py-3.5 px-6 font-semibold text-[#0F172A]">{u.full_name}</td>
                    <td className="py-3.5 px-6">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${getRoleBadgeClass(
                          u.role
                        )}`}
                      >
                        {u.role}
                      </span>
                    </td>
                    <td className="py-3.5 px-6">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={active}
                        onClick={() => void handleToggleActive(u)}
                        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#16A34A] border-[#16A34A]'
                            : 'bg-[#CBD5E1] border-[#94A3B8]'
                        }`}
                        aria-label={`Status ${u.username}: ${active ? 'Aktif' : 'Nonaktif'}`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                            active ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      <button
                        type="button"
                        onClick={() => openEditModal(u)}
                        className="min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[#0F172A] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Edit3 className="w-4 h-4 text-[#475569]" />
                        <span>Edit</span>
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-modal-title"
        >
          <div className="w-full max-w-md bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg shadow-lg overflow-hidden max-h-[90dvh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
              <h3 id="user-modal-title" className="font-headline text-lg font-bold text-[#0F172A]">
                {editingUser ? 'Edit Pengguna' : 'Tambah Pengguna Baru'}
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
                <label className="block text-sm font-semibold text-[#0F172A] mb-1.5" htmlFor="u-username">
                  Username
                </label>
                <input
                  id="u-username"
                  type="text"
                  disabled={Boolean(editingUser)}
                  value={form.username}
                  onChange={(e) => setForm((prev) => ({ ...prev, username: e.target.value }))}
                  placeholder="Contoh: budi_pos"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] font-mono-tabular text-sm font-medium text-[#0F172A] disabled:bg-[#F8FAFC] disabled:text-[#475569] focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#0F172A] mb-1.5" htmlFor="u-fullname">
                  Nama Lengkap
                </label>
                <input
                  id="u-fullname"
                  type="text"
                  value={form.fullName}
                  onChange={(e) => setForm((prev) => ({ ...prev, fullName: e.target.value }))}
                  placeholder="Contoh: Budi Santoso"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#0F172A] mb-1.5" htmlFor="u-role">
                  Role Akses
                </label>
                <select
                  id="u-role"
                  value={form.role}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, role: e.target.value as UserRole }))
                  }
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="PETUGAS">PETUGAS</option>
                  <option value="PENGAWAS">PENGAWAS</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#0F172A] mb-1.5" htmlFor="u-password">
                  {editingUser ? 'Password Baru (Opsional)' : 'Password'}
                </label>
                <input
                  id="u-password"
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm((prev) => ({ ...prev, password: e.target.value }))}
                  placeholder={editingUser ? 'Kosongkan jika tidak diubah' : 'Minimal 6 karakter'}
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#E2E8F0] text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              <label className="flex items-center gap-2.5 text-sm font-medium text-[#0F172A] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                  className="w-4 h-4 rounded border-[#CBD5E1] text-[#2563EB] focus:ring-[#2563EB]"
                />
                <span>Akun Aktif</span>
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
  );
};
