'use client';
import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { Initiative, InitiativeActivity, User } from '@/types';
import { formatTimestamp } from '@/lib/formatDate';
import { approvalCount, approvalsNeeded, goLiveBlockedReason, hasMajority, isDraft } from '@/lib/initiativeApproval';

interface Props {
  initiative: Initiative;
  user: User;
  /** Called with the initiative as the server returns it after every change. */
  onChanged: (initiative: Initiative) => void;
}

const NAVY = '#37352F';
const ORANGE = '#C2410C';

interface Member { id: string; name: string }

/** One line of the log, in words. Comments are rendered separately. */
function describe(entry: InitiativeActivity): string {
  const who = entry.actor?.name ?? 'A removed user';
  const body = entry.body ?? '';
  switch (entry.type) {
    case 'created':
      return body ? `${who} created it as a draft that needs approval` : `${who} created it`;
    case 'edited':
      return body ? `${who} ${body.charAt(0).toLowerCase()}${body.slice(1)}` : `${who} edited it`;
    case 'approver_added':
      return `${who} added ${body || 'someone'} as an approver`;
    case 'approver_removed':
      return `${who} removed ${body || 'someone'} as an approver`;
    case 'approved':
      return body ? `${who} approved (${body})` : `${who} approved`;
    case 'approval_withdrawn':
      return body ? `${who} withdrew their approval (${body})` : `${who} withdrew their approval`;
    case 'went_live':
      return `${who} took it live ${body}`.trim();
    default:
      return `${who} updated it`;
  }
}

/**
 * The approval side of an initiative that needed it: who is approving it, where
 * each of them stands, the comments between them and the creator, and the
 * button that takes it live.
 *
 * While it is a draft this is a working space. The creator chooses approvers;
 * every approver sees every other approver and the whole log; anyone of them can
 * comment before deciding, so the creator can adjust the initiative; and the
 * creator can take it live once more than half have approved.
 *
 * Once it is live the same panel stays, read-only, as the record of how it was
 * approved.
 */
export default function InitiativeApproval({ initiative, user, onChanged }: Props) {
  const draft = isDraft(initiative);
  const approvers = initiative.approvers ?? [];
  const isCreator = initiative.createdById === user.id || user.role === 'admin';
  const mine = approvers.find((a) => a.userId === user.id);
  const canComment = draft && (isCreator || !!mine);
  const { approved, total } = approvalCount(approvers);
  const blocked = goLiveBlockedReason(approvers);

  const [activity, setActivity] = useState<InitiativeActivity[]>([]);
  const [loadingLog, setLoadingLog] = useState(true);
  const [members, setMembers] = useState<Member[]>([]);
  const [newApproverId, setNewApproverId] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  // `updatedAt` moves with every entry the server writes, so watching it keeps
  // the log current when somebody else comments or approves.
  useEffect(() => {
    let live = true;
    api
      .get<InitiativeActivity[]>(`/initiatives/${initiative.id}/activity`)
      .then(({ data }) => { if (live) setActivity(Array.isArray(data) ? data : []); })
      .catch(() => { if (live) setError('Could not load the activity log.'); })
      .finally(() => { if (live) setLoadingLog(false); });
    return () => { live = false; };
  }, [initiative.id, initiative.updatedAt]);

  // The people who could be asked to approve: the board's members, less the
  // creator. Only needed by whoever can choose approvers.
  const canManage = draft && isCreator;
  useEffect(() => {
    if (!canManage) return;
    let live = true;
    api
      .get<{ members?: { user: Member }[] }>(`/boards/${initiative.boardId}`)
      .then(({ data }) => {
        if (!live) return;
        const list = (data?.members ?? []).map((m) => m.user).filter(Boolean);
        setMembers(list.sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch(() => { if (live) setMembers([]); });
    return () => { live = false; };
  }, [canManage, initiative.boardId]);

  const candidates = members.filter(
    (m) => m.id !== initiative.createdById && !approvers.some((a) => a.userId === m.id)
  );

  const run = async (key: string, action: () => Promise<{ data: Initiative }>, failure: string) => {
    setBusy(key);
    setError('');
    try {
      const { data } = await action();
      onChanged(data);
      return true;
    } catch (e: any) {
      setError(e.response?.data?.error || failure);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const addApprover = async () => {
    if (!newApproverId) return;
    const ok = await run(
      'add',
      () => api.post<Initiative>(`/initiatives/${initiative.id}/approvers`, { userId: newApproverId }),
      'Could not add that approver.'
    );
    if (ok) setNewApproverId('');
  };

  const removeApprover = (userId: string) =>
    run(
      `remove:${userId}`,
      () => api.delete<Initiative>(`/initiatives/${initiative.id}/approvers/${userId}`),
      'Could not remove that approver.'
    );

  const decide = (approve: boolean) =>
    run(
      'decide',
      () => api.post<Initiative>(`/initiatives/${initiative.id}/approval`, { approve }),
      'Could not record that.'
    );

  const goLive = () =>
    run('live', () => api.post<Initiative>(`/initiatives/${initiative.id}/go-live`), 'Could not take it live.');

  const postComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!comment.trim()) return;
    const ok = await run(
      'comment',
      () => api.post<Initiative>(`/initiatives/${initiative.id}/comments`, { body: comment }),
      'Could not post that comment.'
    );
    if (ok) setComment('');
  };

  return (
    <section aria-label={`Approval of ${initiative.title}`} className="pt-2 border-t border-gray-100 space-y-3">
      <div>
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1">Approval</h3>
        <p className="text-xs text-gray-600">
          {draft
            ? total === 0
              ? 'Draft. Add the people who need to approve it.'
              : `Draft. ${approved} of ${total} approved; ${approvalsNeeded(total)} needed to go live.`
            : `Live${initiative.wentLiveAt && formatTimestamp(initiative.wentLiveAt) ? ` since ${formatTimestamp(initiative.wentLiveAt)}` : ''}, with ${approved} of ${total} approvals.`}
        </p>
      </div>

      {/* Every approver sees every other approver, and where each one stands. */}
      {approvers.length > 0 && (
        <ul className="space-y-1.5" aria-label="Approvers">
          {approvers.map((a) => {
            const yes = a.status === 'approved';
            return (
              <li key={a.id} className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-medium text-gray-800 truncate min-w-0 flex-1">
                  {a.user.name}{a.userId === user.id ? ' (you)' : ''}
                </span>
                <span
                  className="text-[10px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap flex-shrink-0"
                  style={yes
                    ? { background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0' }
                    : { background: '#f9fafb', color: '#4b5563', border: '1px solid #e5e7eb' }}
                >
                  {yes ? 'Approved' : 'Waiting'}
                </span>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => removeApprover(a.userId)}
                    disabled={busy === `remove:${a.userId}`}
                    aria-label={`Remove ${a.user.name} as an approver`}
                    className="w-6 h-6 flex-shrink-0 flex items-center justify-center rounded text-gray-500 hover:bg-gray-100 disabled:opacity-50"
                  >
                    ×
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canManage && (
        <div className="flex gap-2">
          <label htmlFor={`approver-${initiative.id}`} className="sr-only">Add an approver</label>
          <select
            id={`approver-${initiative.id}`}
            value={newApproverId}
            onChange={(e) => setNewApproverId(e.target.value)}
            className="min-w-0 flex-1 px-2 py-1.5 text-xs text-gray-900 bg-white rounded-lg border border-gray-200"
          >
            <option value="">{candidates.length ? 'Choose an approver…' : 'No other board members to add'}</option>
            {candidates.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={addApprover}
            disabled={!newApproverId || busy === 'add'}
            className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-gray-200 text-gray-700 hover:text-gray-900 disabled:opacity-50"
          >
            {busy === 'add' ? 'Adding…' : 'Add'}
          </button>
        </div>
      )}

      {draft && mine && (
        <button
          type="button"
          onClick={() => decide(mine.status !== 'approved')}
          disabled={busy === 'decide'}
          className="w-full py-2 min-h-[40px] text-sm font-bold rounded-lg disabled:opacity-60"
          style={mine.status === 'approved'
            ? { background: 'white', color: '#4b5563', border: '1px solid #e5e7eb' }
            : { background: '#047857', color: 'white' }}
        >
          {mine.status === 'approved' ? 'Withdraw my approval' : 'Approve'}
        </button>
      )}

      {canManage && (
        <div className="space-y-1">
          <button
            type="button"
            onClick={goLive}
            disabled={!hasMajority(approvers) || busy === 'live'}
            className="w-full py-2 min-h-[40px] text-sm font-bold text-white rounded-lg disabled:opacity-50"
            style={{ background: ORANGE }}
          >
            {busy === 'live' ? 'Taking it live…' : 'Take live'}
          </button>
          {blocked && <p className="text-xs text-gray-500">{blocked}</p>}
        </div>
      )}

      {error && (
        <p role="alert" className="px-3 py-2 rounded-lg text-xs bg-red-50 text-red-700 border border-red-200">
          {error}
        </p>
      )}

      <div>
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1.5">Activity</h3>
        {loadingLog ? (
          <p className="text-xs text-gray-500">Loading…</p>
        ) : activity.length === 0 ? (
          <p className="text-xs text-gray-500">Nothing yet.</p>
        ) : (
          <ol className="space-y-2" aria-label="Activity log">
            {activity.map((entry) => (
              <li key={entry.id}>
                {entry.type === 'comment' ? (
                  <div className="rounded-lg bg-gray-50 border border-gray-100 px-2.5 py-2">
                    <p className="text-[11px] text-gray-500 mb-0.5">
                      <span className="font-semibold" style={{ color: NAVY }}>
                        {entry.actor?.name ?? 'A removed user'}
                      </span>
                      {formatTimestamp(entry.createdAt) && <> · {formatTimestamp(entry.createdAt)}</>}
                    </p>
                    <p className="text-xs text-gray-800 whitespace-pre-wrap break-words">{entry.body}</p>
                  </div>
                ) : (
                  <p className="text-[11px] text-gray-500">
                    {describe(entry)}
                    {formatTimestamp(entry.createdAt) && <> · {formatTimestamp(entry.createdAt)}</>}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>

      {canComment && (
        <form onSubmit={postComment} className="space-y-1.5">
          <label htmlFor={`comment-${initiative.id}`} className="sr-only">Leave a comment</label>
          <textarea
            id={`comment-${initiative.id}`}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={2}
            placeholder={mine ? 'Suggest a change or ask a question…' : 'Reply to your approvers…'}
            className="w-full px-2.5 py-2 text-xs text-gray-900 placeholder-gray-500 rounded-lg border border-gray-200 resize-y"
          />
          <button
            type="submit"
            disabled={!comment.trim() || busy === 'comment'}
            className="px-3 py-1.5 text-xs font-semibold text-white rounded-lg disabled:opacity-50"
            style={{ background: ORANGE }}
          >
            {busy === 'comment' ? 'Posting…' : 'Comment'}
          </button>
        </form>
      )}
    </section>
  );
}
