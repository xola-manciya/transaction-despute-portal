export type Role = 'CUSTOMER' | 'AGENT' | 'ADMIN';

export type DisputeStatus =
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'MORE_INFO_REQUESTED'
  | 'RESOLVED'
  | 'REJECTED'
  | 'CANCELLED';

export type DisputeReason =
  | 'UNAUTHORISED_TRANSACTION'
  | 'DUPLICATE_CHARGE'
  | 'INCORRECT_AMOUNT'
  | 'MERCHANT_NOT_RECOGNISED'
  | 'SERVICE_NOT_RECEIVED'
  | 'OTHER';

export interface JwtPayload {
  sub: string;
  role: Role;
  email: string;
  iat?: number;
  exp?: number;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: Date;
  updatedAt: Date;
}
