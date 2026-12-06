import { EventEmitter } from 'node:events';

export interface PublicLiveEvent {
  id: string;
  type: 'complaint_created' | 'status_updated' | 'complaint_resolved' | 'complaint_reopened' | 'sla_escalated';
  complaintCode: string;
  categorySlug: string;
  locality: string;
  district: string;
  priority: string;
  status: string;
  summaryText: string;
  isDemo: boolean;
  timestamp: string;
}

export interface NoticeStreamEvent {
  id: string;
  eventType: 'notice_created' | 'notice_updated' | 'notice_deactivated' | 'outage_vote';
  locality: string;
  district: string;
  noticeId?: number;
  noticeType?: string;
  title?: string;
  clusterTriggered?: boolean;
  clusterCode?: string;
  timestamp: string;
}

class LiveEventBus extends EventEmitter {
  private recentEvents: PublicLiveEvent[] = [];

  publish(event: PublicLiveEvent): void {
    this.recentEvents.unshift(event);
    if (this.recentEvents.length > 30) {
      this.recentEvents.length = 30;
    }
    this.emit('live_event', event);
  }

  publishNoticeUpdate(event: NoticeStreamEvent): void {
    this.emit('notice_event', event);
  }

  getRecent(): PublicLiveEvent[] {
    return [...this.recentEvents];
  }
}

export const liveEventBus = new LiveEventBus();
liveEventBus.setMaxListeners(150);
