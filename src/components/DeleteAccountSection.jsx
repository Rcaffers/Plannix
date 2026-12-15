import { clearLessonTitleImportsForOrganisation } from '../utils/lessonTitleImport.js';
import { clearSavedCalendarRecovery } from '../utils/savedCalendar';
import { useEffect, useRef, useState } from 'react';
import { createAccountDeletionController } from '../utils/accountDeletion';
import { useTimetableLayout } from '../context/TimetableLayoutContext';
import { clearDatedLessonsForOrganisation } from '../utils/datedLessonEditor';
import { clearYearDateRecoveryForOrganisation } from '../utils/academicYearDates';
import { clearPlannerDraftsForOrganisation } from '../utils/plannerWorkspace';
import { useAcademicYear } from '../context/AcademicYearContext';

export default function DeleteAccountSection({
  clearAuthenticatedUser,
  getAccountDeletionSession,
  signOutAfterAccountDeletion,
  isAccountDeletionSessionCurrent,
}) {
  const { clearUserLayout } = useTimetableLayout();
  const { clearUserAcademicYear, organisationId } = useAcademicYear();
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [accountError, setAccountError] = useState('');
  const [accountErrorReference, setAccountErrorReference] = useState('');
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [needsReconciliation, setNeedsReconciliation] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const deletePasswordRef = useRef('');
  const mountedRef = useRef(false);

  const callbacks = useRef(null);
  callbacks.current = { clearAuthenticatedUser, getAccountDeletionSession,
    signOutAfterAccountDeletion, isAccountDeletionSessionCurrent,
    clearUserLayout, clearUserAcademicYear, organisationId };
  const deletionControllerRef = useRef(null);
  const makeDeletionController = () => createAccountDeletionController({
    getSession: (...args) => callbacks.current.getAccountDeletionSession(...args),
    clearSensitiveState: () => {
      deletePasswordRef.current = '';
      setDeletePassword('');
    },
    clearAuthenticatedUser: () => callbacks.current.clearAuthenticatedUser?.(),
    clearUserCaches: () => {
      try { clearSavedCalendarRecovery(callbacks.current.organisationId, window.sessionStorage); clearYearDateRecoveryForOrganisation(callbacks.current.organisationId, window.sessionStorage); clearPlannerDraftsForOrganisation(callbacks.current.organisationId, window.sessionStorage); } catch { /* Browser storage may already be unavailable. */ }
      try { clearDatedLessonsForOrganisation(callbacks.current.organisationId, window.sessionStorage); } catch { clearDatedLessonsForOrganisation(callbacks.current.organisationId); }
      try { clearLessonTitleImportsForOrganisation(callbacks.current.organisationId, window.sessionStorage); } catch { clearLessonTitleImportsForOrganisation(callbacks.current.organisationId); }
      callbacks.current.clearUserLayout();
      callbacks.current.clearUserAcademicYear();
    },
    signOut: (...args) => callbacks.current.signOutAfterAccountDeletion?.(...args),
    isCapturedSessionCurrent: (...args) =>
      callbacks.current.isAccountDeletionSessionCurrent?.(...args) ?? true,
    replaceLocation: (path) => window.location.replace(path),
  });
  if (!deletionControllerRef.current) deletionControllerRef.current = makeDeletionController();

  useEffect(() => {
    mountedRef.current = true;
    // StrictMode replays effects without another render. Recreate only after disposal.
    if (deletionControllerRef.current?.isDisposed) {
      deletionControllerRef.current = makeDeletionController();
    }
    return () => {
      mountedRef.current = false;
      deletionControllerRef.current?.dispose();
      deletePasswordRef.current = '';
    };
  }, []);

  function clearDeletionForm() {
    deletePasswordRef.current = '';
    setDeletePassword('');
  }

  function closeDeleteDialog() {
    if (isDeletingAccount) return;
    clearDeletionForm();
    setAccountError('');
    setAccountErrorReference('');
    setIsDeleteDialogOpen(false);
  }

  async function handleDeleteAccount(event) {
    event.preventDefault();
    if (isDeletingAccount) return;
    setAccountError('');
    setAccountErrorReference('');
    setIsDeletingAccount(true);
    const deletionController = deletionControllerRef.current;
    try {
      await deletionController.submit(deletePasswordRef.current);
      if (!mountedRef.current) return;
      setNeedsReconciliation(false);
      setIsDeleteDialogOpen(false);
    } catch (error) {
      if (!mountedRef.current) return;
      setNeedsReconciliation(deletionController.needsReconciliation);
      setAccountError(error.message || 'Could not delete your account. Please try again.');
      setAccountErrorReference(error.requestId || '');
    } finally {
      if (mountedRef.current) {
        clearDeletionForm();
        setIsDeletingAccount(false);
      }
    }
  }

  async function retrySessionCheck() {
    if (isDeletingAccount) return;
    const deletionController = deletionControllerRef.current;
    setIsDeletingAccount(true);
    setAccountError('');
    try {
      await deletionController.retryReconciliation();
      if (!mountedRef.current) return;
      setNeedsReconciliation(false);
      setIsDeleteDialogOpen(false);
    } catch (error) {
      if (!mountedRef.current) return;
      setAccountError(error.message);
    } finally { if (mountedRef.current) setIsDeletingAccount(false); }
  }

  return (
    <>
      <section className="settings-timetable-form settings-danger-zone">
        <h2 className="settings-section-title">Delete account</h2>
        <p className="settings-hint">
          Permanently remove your personal planner and account. Your school organisations and their shared data remain.
        </p>
        <div className="settings-actions">
          <button
            type="button"
            className="settings-reset settings-reset--danger"
            onClick={() => {
              if (window.__plannixConfirmSessionDiscard?.() === false) return;
              if (window.__plannixConfirmClassDiscard?.() === false) return;
              if (window.__plannixConfirmLayoutDiscard?.() === false) return;
              setAccountError(deletionControllerRef.current.needsReconciliation
                ? 'Your account was deleted, but the current session could not be confirmed. Retry the session check.'
                : '');
              setAccountErrorReference('');
              setIsDeleteDialogOpen(true);
            }}
            disabled={isDeletingAccount}
          >
            Delete account
          </button>
        </div>
      </section>

      {isDeleteDialogOpen ? (
        <div className="settings-dialog-backdrop">
          <section
            className="settings-delete-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-account-title"
            aria-describedby="delete-account-description"
          >
            <h2 id="delete-account-title" className="settings-section-title">
              Permanently delete account?
            </h2>
            <p id="delete-account-description" className="settings-hint">
              This permanently removes your personal organisation, personal timetable, classes, and account. It removes
              your memberships from schools but does not delete their shared data. This cannot be undone.
            </p>
            <form onSubmit={handleDeleteAccount} className="settings-delete-form">
              <div className="settings-field">
                <label htmlFor="delete-account-password">Current password</label>
                <input
                  id="delete-account-password"
                  type="password"
                  autoComplete="current-password"
                  minLength={8}
                  maxLength={128}
                  required
                  value={deletePassword}
                  disabled={isDeletingAccount}
                  onChange={(event) => {
                    deletePasswordRef.current = event.target.value;
                    setDeletePassword(event.target.value);
                  }}
                />
              </div>
              <p className="visually-hidden" role="status">{isDeletingAccount ? 'Deleting account…' : ''}</p>
              {accountError ? (
                <div className="settings-delete-error" role="alert">
                  <p>{accountError}</p>
                  {accountErrorReference ? <p>Reference: {accountErrorReference}</p> : null}
                </div>
              ) : null}
              <div className="settings-actions">
                <button
                  type="button"
                  className="settings-reset"
                  onClick={closeDeleteDialog}
                  disabled={isDeletingAccount}
                >
                  Cancel
                </button>
                {needsReconciliation ? (
                  <button type="button" className="settings-reset"
                    onClick={retrySessionCheck} disabled={isDeletingAccount}>
                    Retry session check
                  </button>
                ) : null}
                <button
                  type="submit"
                  className="settings-reset settings-reset--danger"
                  disabled={isDeletingAccount || needsReconciliation
                    || deletePassword.length < 8 || deletePassword.length > 128}
                >
                  Permanently delete account
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </>
  );
}
