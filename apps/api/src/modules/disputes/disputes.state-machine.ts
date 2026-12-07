import { AppError } from '../../shared/errors.js';
import type { DisputeStatus, Role } from '../../shared/types.js';

interface Transition {
  from: DisputeStatus;
  to: DisputeStatus;
  allowedRoles: Role[];
  action: string;
}

export const VALID_TRANSITIONS: Transition[] = [
  { from: 'PENDING', to: 'UNDER_REVIEW', allowedRoles: ['AGENT', 'ADMIN'], action: 'assign' },
  { from: 'PENDING', to: 'CANCELLED', allowedRoles: ['CUSTOMER'], action: 'cancel' },
  {
    from: 'UNDER_REVIEW',
    to: 'MORE_INFO_REQUESTED',
    allowedRoles: ['AGENT', 'ADMIN'],
    action: 'requestInfo',
  },
  {
    from: 'UNDER_REVIEW',
    to: 'RESOLVED',
    allowedRoles: ['AGENT', 'ADMIN'],
    action: 'approve',
  },
  {
    from: 'UNDER_REVIEW',
    to: 'REJECTED',
    allowedRoles: ['AGENT', 'ADMIN'],
    action: 'reject',
  },
  {
    from: 'MORE_INFO_REQUESTED',
    to: 'UNDER_REVIEW',
    allowedRoles: ['CUSTOMER'],
    action: 'uploadDocuments',
  },
];

const TERMINAL_STATES: DisputeStatus[] = ['RESOLVED', 'REJECTED', 'CANCELLED'];

export function assertValidTransition(
  from: DisputeStatus,
  to: DisputeStatus,
  actorRole: Role,
): void {
  if (TERMINAL_STATES.includes(from)) {
    throw new AppError(
      422,
      'INVALID_TRANSITION',
      `Dispute is in terminal state ${from} — no further transitions are permitted.`,
    );
  }

  const valid = VALID_TRANSITIONS.find(
    (t) => t.from === from && t.to === to && t.allowedRoles.includes(actorRole),
  );

  if (!valid) {
    throw new AppError(
      422,
      'INVALID_TRANSITION',
      `Transition from ${from} to ${to} is not permitted for role ${actorRole}.`,
    );
  }
}
