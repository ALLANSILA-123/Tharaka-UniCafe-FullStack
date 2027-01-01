import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Eye, EyeOff, Pencil, Plus, Search, Trash2, UsersRound, X } from 'lucide-react';
import type { StudentAccount, StudentAccountInput } from '../types';
import { formatCurrency } from '../utils/format';

interface StudentsViewProps {
  students: StudentAccount[];
  createModalOpen: boolean;
  onOpenCreateModal: () => void;
  onCloseCreateModal: () => void;
  onCreateStudent: (input: StudentAccountInput) => Promise<StudentAccount>;
  onUpdateStudent: (id: number, input: StudentAccountInput) => Promise<StudentAccount>;
  onDeleteStudent: (id: number) => Promise<void>;
}

interface StudentFormValues {
  fullName: string;
  username: string;
  registrationNumber: string;
  email: string;
  phone: string;
  password: string;
}

const EMPTY_FORM: StudentFormValues = {
  fullName: '',
  username: '',
  registrationNumber: '',
  email: '',
  phone: '',
  password: '',
};

function joinedDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('en-KE', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function StudentsView({
  students,
  createModalOpen,
  onOpenCreateModal,
  onCloseCreateModal,
  onCreateStudent,
  onUpdateStudent,
  onDeleteStudent,
}: StudentsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [orderFilter, setOrderFilter] = useState<'all' | 'with-orders' | 'no-orders'>('all');
  const [editingStudent, setEditingStudent] = useState<StudentAccount | null>(null);
  const [studentToDelete, setStudentToDelete] = useState<StudentAccount | null>(null);
  const [form, setForm] = useState<StudentFormValues>(EMPTY_FORM);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [formError, setFormError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const formOpen = createModalOpen || Boolean(editingStudent);

  const filteredStudents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return students.filter((student) => {
      if (orderFilter === 'with-orders' && student.orderCount === 0) return false;
      if (orderFilter === 'no-orders' && student.orderCount !== 0) return false;
      if (!query) return true;
      return [
        student.fullName,
        student.registrationNumber,
        student.username,
        student.email,
        student.phone ?? '',
      ].some((value) => value.toLowerCase().includes(query));
    });
  }, [students, searchQuery, orderFilter]);

  useEffect(() => {
    if (editingStudent) {
      setForm({
        fullName: editingStudent.fullName,
        username: editingStudent.username,
        registrationNumber: editingStudent.registrationNumber,
        email: editingStudent.email,
        phone: editingStudent.phone ?? '',
        password: '',
      });
    } else if (createModalOpen) {
      setForm(EMPTY_FORM);
    }
    setFormError('');
  }, [createModalOpen, editingStudent]);

  useEffect(() => {
    if (formOpen && passwordVisible) passwordInputRef.current?.focus();
  }, [formOpen, passwordVisible]);

  useEffect(() => {
    if (!formOpen && !studentToDelete) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || saving || deleting) return;
      if (studentToDelete) {
        setStudentToDelete(null);
        setDeleteError('');
      } else {
        closeForm();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [formOpen, studentToDelete, saving, deleting]);

  const closeForm = () => {
    setEditingStudent(null);
    setPasswordVisible(false);
    setFormError('');
    onCloseCreateModal();
  };

  const openEditStudent = (student: StudentAccount, revealPassword = false) => {
    setEditingStudent(student);
    setPasswordVisible(revealPassword);
  };

  const updateForm = (field: keyof StudentFormValues, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const submitForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setFormError('');
    const input: StudentAccountInput = {
      fullName: form.fullName.trim(),
      username: form.username.trim(),
      registrationNumber: form.registrationNumber.trim(),
      email: form.email.trim().toLowerCase(),
      phone: form.phone.trim() || null,
      password: form.password || undefined,
    };
    try {
      if (editingStudent) {
        await onUpdateStudent(editingStudent.id, input);
      } else {
        await onCreateStudent(input);
      }
      closeForm();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not save student account.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!studentToDelete) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await onDeleteStudent(studentToDelete.id);
      setStudentToDelete(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete student account.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="flex flex-col gap-3 rounded-xl border border-[#E5E7EB] bg-white p-4 dark:border-[#232E3B] dark:bg-[#131A22] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#EEF6F5] text-[#0F766E] dark:bg-[#102927] dark:text-[#2DD4BF]">
            <UsersRound className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-[15px] font-semibold text-[#111827] dark:text-[#F1F5F9]">Student accounts</h2>
            <p className="text-[12px] text-[#64748B] dark:text-[#94A3B8]">
              {students.length.toLocaleString()} registered students
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenCreateModal}
          className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-[#0F766E] px-4 text-[13px] font-semibold text-white hover:bg-[#0D645D] dark:bg-[#14B8A6] dark:text-[#08201E] dark:hover:bg-[#2DD4BF]"
        >
          <Plus className="h-4 w-4" />
          Add Student
        </button>
      </section>

      <section className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white dark:border-[#232E3B] dark:bg-[#131A22]">
        <div className="flex flex-col gap-3 border-b border-[#E5E7EB] p-4 dark:border-[#232E3B] sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[14px] font-semibold text-[#111827] dark:text-[#F1F5F9]">Registered students</h2>
            <p className="mt-0.5 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
              Showing {filteredStudents.length} of {students.length}
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search students"
                aria-label="Search students"
                className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-white pl-9 pr-3 text-[13px] text-[#111827] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40 dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9] sm:w-[220px]"
              />
            </label>
            <select
              value={orderFilter}
              onChange={(event) => setOrderFilter(event.target.value as typeof orderFilter)}
              aria-label="Filter students by orders"
              className="h-9 rounded-lg border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40 dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
            >
              <option value="all">All students</option>
              <option value="with-orders">With orders</option>
              <option value="no-orders">No orders</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1160px] text-left text-[12px]">
            <thead className="bg-[#F8FAFC] text-[10px] uppercase tracking-wide text-[#64748B] dark:bg-[#0F151C] dark:text-[#94A3B8]">
              <tr>
                <th className="px-4 py-3 font-semibold">Full Name</th>
                <th className="px-4 py-3 font-semibold">Registration Number</th>
                <th className="px-4 py-3 font-semibold">Username</th>
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">Phone</th>
                <th className="px-4 py-3 font-semibold">Password</th>
                <th className="px-4 py-3 text-right font-semibold">Orders</th>
                <th className="px-4 py-3 text-right font-semibold">Total Spent</th>
                <th className="px-4 py-3 font-semibold">Joined</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB] dark:divide-[#232E3B]">
              {filteredStudents.map((student) => (
                <tr key={student.id} className="text-[#334155] dark:text-[#CBD5E1]">
                  <td className="px-4 py-3 font-semibold text-[#111827] dark:text-[#F1F5F9]">{student.fullName}</td>
                  <td className="px-4 py-3 font-mono">{student.registrationNumber}</td>
                  <td className="px-4 py-3">{student.username}</td>
                  <td className="px-4 py-3">{student.email}</td>
                  <td className="px-4 py-3">{student.phone || '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span aria-label="Password hidden" className="font-mono tracking-widest">••••••••</span>
                      <button
                        type="button"
                        onClick={() => openEditStudent(student, true)}
                        aria-label={`Set a new password for ${student.fullName}`}
                        title="Open password reset"
                        className="flex h-7 w-7 items-center justify-center rounded-md text-[#475569] hover:bg-[#F3F4F6] hover:text-[#0F766E] dark:text-[#94A3B8] dark:hover:bg-[#1A232E] dark:hover:text-[#2DD4BF]"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{student.orderCount.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatCurrency(student.totalSpent)}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{joinedDate(student.createdAt)}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => openEditStudent(student)}
                        aria-label={`Edit ${student.fullName}`}
                        className="flex h-8 w-8 items-center justify-center rounded-md text-[#475569] hover:bg-[#F3F4F6] hover:text-[#0F766E] dark:text-[#94A3B8] dark:hover:bg-[#1A232E] dark:hover:text-[#2DD4BF]"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStudentToDelete(student);
                          setDeleteError('');
                        }}
                        aria-label={`Delete ${student.fullName}`}
                        className="flex h-8 w-8 items-center justify-center rounded-md text-[#B91C1C] hover:bg-[#FEF2F2] dark:text-[#F87171] dark:hover:bg-[#2B1214]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {filteredStudents.length === 0 && (
          <div className="px-5 py-12 text-center">
            <p className="text-[14px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
              {students.length === 0 ? 'No student accounts yet' : 'No students match this filter'}
            </p>
            <p className="mt-1 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
              {students.length === 0 ? 'Add a student to get started.' : 'Try a different search or order filter.'}
            </p>
          </div>
        )}
      </section>

      {formOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0C1116]/55 p-3 backdrop-blur-[2px] sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) closeForm();
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="student-form-title"
            onSubmit={(event) => void submitForm(event)}
            className="relative max-h-[calc(100vh-24px)] w-full max-w-[560px] overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white shadow-2xl dark:border-[#232E3B] dark:bg-[#131A22] sm:max-h-[calc(100vh-40px)]"
          >
            <div className="sticky top-0 z-10 flex items-start justify-between border-b border-[#E5E7EB] bg-white px-5 py-4 dark:border-[#232E3B] dark:bg-[#131A22] sm:px-6">
              <div>
                <h2 id="student-form-title" className="font-display text-[18px] font-semibold text-[#111827] dark:text-[#F1F5F9]">
                  {editingStudent ? 'Edit student' : 'Add student'}
                </h2>
                <p className="mt-1 text-[12px] text-[#64748B] dark:text-[#94A3B8]">
                  {editingStudent ? 'Update account details or set a new portal password.' : 'Create a student login for the Tharaka UniCafe portal.'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeForm}
                disabled={saving}
                aria-label="Close student form"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#64748B] hover:bg-[#F3F4F6] disabled:opacity-50 dark:text-[#94A3B8] dark:hover:bg-[#1A232E]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-3 px-5 py-4 sm:grid-cols-2 sm:px-6">
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Full name</span>
                <input required maxLength={150} value={form.fullName} onChange={(event) => updateForm('fullName', event.target.value)} autoComplete="name" className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#111827] outline-none focus:border-[#0F766E] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9]" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Username</span>
                <input required minLength={3} maxLength={50} value={form.username} onChange={(event) => updateForm('username', event.target.value)} autoComplete="username" className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#111827] outline-none focus:border-[#0F766E] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9]" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Registration number</span>
                <input required minLength={3} maxLength={50} value={form.registrationNumber} onChange={(event) => updateForm('registrationNumber', event.target.value)} autoComplete="off" className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#111827] outline-none focus:border-[#0F766E] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9]" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Email</span>
                <input required type="email" maxLength={150} value={form.email} onChange={(event) => updateForm('email', event.target.value)} autoComplete="email" className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#111827] outline-none focus:border-[#0F766E] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9]" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Phone (optional)</span>
                <input type="tel" maxLength={20} value={form.phone} onChange={(event) => updateForm('phone', event.target.value)} autoComplete="tel" placeholder="0712 345 678" className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#111827] outline-none focus:border-[#0F766E] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9]" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  {editingStudent ? 'New password (optional)' : 'Password'}
                </span>
                <div className="relative">
                  <input
                    ref={passwordInputRef}
                    type={passwordVisible ? 'text' : 'password'}
                    required={!editingStudent}
                    minLength={8}
                    maxLength={72}
                    value={form.password}
                    onChange={(event) => updateForm('password', event.target.value)}
                    autoComplete="new-password"
                    placeholder={editingStudent ? 'Leave blank to keep current' : 'At least 8 characters'}
                    className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 pr-10 text-[13px] text-[#111827] outline-none focus:border-[#0F766E] dark:border-[#2A3644] dark:bg-[#0F151C] dark:text-[#F1F5F9]"
                  />
                  <button
                    type="button"
                    onClick={() => setPasswordVisible((visible) => !visible)}
                    aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                    className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] hover:bg-[#F3F4F6] dark:text-[#94A3B8] dark:hover:bg-[#1A232E]"
                  >
                    {passwordVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </label>
            </div>

            {formError && (
              <p role="alert" className="mx-5 mb-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#B91C1C] dark:border-[#5B2126] dark:bg-[#2B1214] dark:text-[#F87171] sm:mx-6">
                {formError}
              </p>
            )}

            <div className="flex justify-end gap-2 border-t border-[#E5E7EB] px-5 py-4 dark:border-[#232E3B] sm:px-6">
              <button type="button" onClick={closeForm} disabled={saving} className="h-9 rounded-lg border border-[#E5E7EB] px-4 text-[12px] font-semibold text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-50 dark:border-[#2A3644] dark:text-[#CBD5E1] dark:hover:bg-[#1A232E]">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="h-9 rounded-lg bg-[#0F766E] px-4 text-[12px] font-semibold text-white hover:bg-[#0D645D] disabled:opacity-50 dark:bg-[#14B8A6] dark:text-[#08201E] dark:hover:bg-[#2DD4BF]">
                {saving ? 'Saving...' : editingStudent ? 'Save changes' : 'Create student'}
              </button>
            </div>
          </form>
        </div>
      )}

      {studentToDelete && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0C1116]/60 p-4 backdrop-blur-[2px]">
          <section role="alertdialog" aria-modal="true" aria-labelledby="delete-student-title" className="w-full max-w-[420px] rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-2xl dark:border-[#232E3B] dark:bg-[#131A22]">
            <h2 id="delete-student-title" className="text-[16px] font-semibold text-[#111827] dark:text-[#F1F5F9]">Delete student account?</h2>
            <p className="mt-2 text-[13px] text-[#64748B] dark:text-[#94A3B8]">
              Delete {studentToDelete.fullName}? Accounts with order history can’t be deleted so transaction records remain intact.
            </p>
            {deleteError && <p role="alert" className="mt-3 text-[12px] text-[#B91C1C] dark:text-[#F87171]">{deleteError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={deleting} onClick={() => { setStudentToDelete(null); setDeleteError(''); }} className="h-9 rounded-lg border border-[#E5E7EB] px-4 text-[12px] font-semibold text-[#475569] disabled:opacity-50 dark:border-[#2A3644] dark:text-[#CBD5E1]">
                Cancel
              </button>
              <button type="button" disabled={deleting} onClick={() => void confirmDelete()} className="h-9 rounded-lg bg-[#B91C1C] px-4 text-[12px] font-semibold text-white hover:bg-[#991B1B] disabled:opacity-50">
                {deleting ? 'Deleting...' : 'Delete student'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
