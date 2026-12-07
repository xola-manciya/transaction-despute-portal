import { EventEmitter } from 'node:events';
import type { DisputeStatus } from './types.js';

export interface DisputeStatusChangedEvent {
  type: 'DisputeStatusChanged';
  disputeId: string;
  userId: string;
  newStatus: DisputeStatus;
  note?: string;
  actorId: string;
}

export interface NotificationCreatedEvent {
  type: 'NotificationCreated';
  notificationId: string;
  userId: string;
}

export type AppEvent = DisputeStatusChangedEvent | NotificationCreatedEvent;

class TypedEventBus extends EventEmitter {
  emit<T extends AppEvent>(event: T['type'], payload: T): boolean {
    return super.emit(event, payload);
  }

  on<T extends AppEvent>(
    event: T['type'],
    listener: (payload: T) => void,
  ): this {
    return super.on(event, listener as (payload: unknown) => void);
  }

  off<T extends AppEvent>(
    event: T['type'],
    listener: (payload: T) => void,
  ): this {
    return super.off(event, listener as (payload: unknown) => void);
  }
}

export const eventBus = new TypedEventBus();
