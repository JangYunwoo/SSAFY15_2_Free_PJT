import { useRef, useState } from 'react';
import { authApi } from '../api/authApi.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';

export default function AccountWithdrawal({ engine }) {
  const { t } = useI18n();
  const [confirmation, setConfirmation] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  const submit = async (event) => {
    event.preventDefault();
    if (confirmation !== 'DELETE' || submitting.current) return;
    submitting.current = true; setBusy(true); setError('');
    try {
      await authApi.withdraw({ confirmation, currentPassword: password });
      engine.closePhone();
      engine.endSession();
      engine.toTitle();
    } catch (e) { setError(localizedErrorMessage(e,t,'accountWithdrawalFailed')); }
    finally { submitting.current = false; setBusy(false); }
  };
  return <details className="account-withdrawal" onToggle={(e) => {
    if (!e.currentTarget.open) { setConfirmation(''); setPassword(''); setError(''); }
  }}>
    <summary>{t('accountWithdrawalTitle')}</summary>
    <form className="phone-password" onSubmit={submit}>
      <p>{t('accountWithdrawalWarning')}</p>
      <label>{t('accountWithdrawalPassword')}
        <input type="password" autoComplete="current-password" maxLength={64} value={password}
          onChange={(e) => setPassword(e.target.value)} disabled={busy} />
      </label>
      <label>{t('accountWithdrawalConfirmation')}
        <input autoComplete="off" spellCheck={false} maxLength={6} value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)} disabled={busy} />
      </label>
      <button type="submit" className="btn" disabled={busy || confirmation !== 'DELETE'}>
        {t(busy ? 'accountWithdrawalBusy' : 'accountWithdrawalSubmit')}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  </details>;
}
