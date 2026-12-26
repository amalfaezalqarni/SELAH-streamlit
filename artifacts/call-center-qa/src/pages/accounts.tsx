import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { createUser, getListUsersQueryKey, updateUser, useListUsers, type User, type UserRole } from '@workspace/api-client-react';
import { Plus } from 'lucide-react';
import { bi, Card, errorText, serverText, t, type Lang } from '@/components/shared';

const EMPTY = { username: '', displayName: '', password: '', role: 'employee' as UserRole };

export function Accounts({ lang, user, notify }: { lang: Lang; user: User; notify: (s: string) => void }) {
  const queryClient = useQueryClient();
  const { data: users = [] } = useListUsers();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');

  const change = (field: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm({ ...form, [field]: e.target.value });
  const refresh = () => queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
  const explain = (err: unknown) => serverText(errorText(err, bi(lang, 'That did not work. Please try again.', 'لم تنجح العملية. حاول مرة أخرى.')), lang);
  const close = () => { setOpen(false); setForm(EMPTY); setError(''); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await createUser(form);
      close();
      notify(bi(lang, 'Account created.', 'تم إنشاء الحساب.'));
      await refresh();
    } catch (err) {
      setError(explain(err));
    }
  };
  const toggle = async (row: User) => {
    try {
      await updateUser(row.id, { active: !row.active });
    } catch (err) {
      notify(explain(err));
    }
    await refresh();
  };

  return (
    <div style={{ marginTop: 14 }}>
      <Card
        title={bi(lang, 'Accounts', 'الحسابات')}
        action={<button className="btn" onClick={() => setOpen(true)} data-testid="button-add-account"><Plus />{bi(lang, 'Add account', 'إضافة حساب')}</button>}
      >
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr>{[t('name', lang), bi(lang, 'Username', 'اسم المستخدم'), bi(lang, 'Role', 'الدور'), t('status', lang), t('actions', lang)].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>
              {users.map((row) => (
                <tr key={row.id} data-testid={`row-account-${row.username}`}>
                  <td>{row.displayName}</td>
                  <td>{row.username}</td>
                  <td>{t(row.role, lang)}</td>
                  <td><span className={`badge ${row.active ? 'green' : 'gray'}`}>{row.active ? t('active', lang) : bi(lang, 'Switched off', 'موقوف')}</span></td>
                  <td>{row.id !== user.id && <button className="btn" onClick={() => void toggle(row)}>{row.active ? bi(lang, 'Switch off', 'إيقاف') : bi(lang, 'Switch on', 'تفعيل')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {open && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <form className="modal" role="dialog" aria-modal="true" aria-label={bi(lang, 'Add account', 'إضافة حساب')} onSubmit={(e) => void submit(e)}>
            <h3>{bi(lang, 'Add account', 'إضافة حساب')}</h3>
            <div className="form-field"><label htmlFor="new-name">{t('name', lang)}</label><input id="new-name" required value={form.displayName} onChange={change('displayName')} /></div>
            <div className="form-field"><label htmlFor="new-username">{bi(lang, 'Username', 'اسم المستخدم')}</label><input id="new-username" required autoComplete="off" value={form.username} onChange={change('username')} /></div>
            <div className="form-field"><label htmlFor="new-password">{bi(lang, 'Password (at least 10 characters)', 'كلمة المرور (10 أحرف على الأقل)')}</label><input id="new-password" type="password" autoComplete="new-password" required minLength={10} value={form.password} onChange={change('password')} /></div>
            <div className="form-field"><label htmlFor="new-role">{bi(lang, 'Role', 'الدور')}</label><select id="new-role" value={form.role} onChange={change('role')}><option value="employee">{t('employee', lang)}</option><option value="supervisor">{t('supervisor', lang)}</option></select></div>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="modal-actions"><button type="button" className="btn" onClick={close}>{t('cancel', lang)}</button><button className="btn btn-primary" data-testid="button-save-account">{t('add', lang)}</button></div>
          </form>
        </div>
      )}
    </div>
  );
}
