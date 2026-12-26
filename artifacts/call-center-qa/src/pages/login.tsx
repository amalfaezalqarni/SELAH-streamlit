import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getGetCurrentUserQueryKey, signIn } from '@workspace/api-client-react';
import { Headphones } from 'lucide-react';
import { bi, errorText, serverText, type Lang } from '@/components/shared';

export function Login({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  const queryClient = useQueryClient();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const user = await signIn({ username, password });
      queryClient.setQueryData(getGetCurrentUserQueryKey(), user);
    } catch (err) {
      const fallback = bi(lang, 'Sign-in failed. Please try again.', 'تعذر تسجيل الدخول. حاول مرة أخرى.');
      setError(serverText(errorText(err, fallback), lang));
      setBusy(false);
    }
  };

  return (
    <div className={`login ${lang === 'ar' ? 'rtl' : ''}`}>
      <form className="card login-card" onSubmit={(e) => void submit(e)}>
        <div className="login-brand">
          <div className="brand-mark"><Headphones size={14} /></div>
          <strong>SELAH</strong>
          <button type="button" className="lang-btn" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')} data-testid="button-login-language">
            {lang === 'en' ? 'العربية' : 'English'}
          </button>
        </div>
        <h1 className="page-title">{bi(lang, 'Sign in', 'تسجيل الدخول')}</h1>
        <div className="form-field">
          <label htmlFor="username">{bi(lang, 'Username', 'اسم المستخدم')}</label>
          <input id="username" autoComplete="username" autoFocus required value={username} onChange={(e) => setUsername(e.target.value)} data-testid="input-username" />
        </div>
        <div className="form-field">
          <label htmlFor="password">{bi(lang, 'Password', 'كلمة المرور')}</label>
          <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} data-testid="input-password" />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary" disabled={busy} data-testid="button-sign-in">{bi(lang, 'Sign in', 'دخول')}</button>
      </form>
    </div>
  );
}
