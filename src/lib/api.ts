import type {
  ApiErrorResponse,
  AppSettingsResponse,
  BulkCancelDispenserPayload,
  BulkCancelDispenserResponse,
  CancelParkingPayload,
  CloseShiftPayload,
  CreateUserPayload,
  CreateVehiclePayload,
  DashboardReportResponse,
  ExceptionActionType,
  ExceptionAuditListResponse,
  ExceptionAuditLogItem,
  ExceptionReviewStatus,
  ExportMonthResponse,
  GateOverridePayload,
  LoginPayload,
  LostTicketPayload,
  LostTicketResponse,
  OfflineClaimPayload,
  OpenShiftPayload,
  ParkingEntryPayload,
  ParkingExitPayload,
  ParkingTransaction,
  PaymentMethod,
  PurgeableMonthItem,
  PurgePayload,
  PurgeResponse,
  ReprintParkingPayload,
  ReprintParkingResponse,
  ResetTransactionsPayload,
  ResetTransactionsResponse,
  ReviewExceptionPayload,
  RollupPayload,
  RollupResponse,
  ShiftRecord,
  StorageStatusResponse,
  SyncBatchPayload,
  SyncBatchResponse,
  UpdateAppSettingsPayload,
  UpdateUserPayload,
  UpdateVehiclePayload,
  UserPublic,
  VehicleType,
} from '../types/domain';

export const SESSION_REPLACED_EVENT = 'nomor-parkir:session-replaced';
export const SESSION_REPLACED_CODE = 'SESSION_REPLACED';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly activeShift?: ShiftRecord;

  constructor(message: string, status: number, code?: string, activeShift?: ShiftRecord) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.activeShift = activeShift;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `Permintaan gagal (HTTP ${response.status})`;
    let code: string | undefined;
    let activeShift: ShiftRecord | undefined;
    try {
      const errBody = (await response.json()) as Partial<ApiErrorResponse>;
      if (typeof errBody.error === 'string' && errBody.error.length > 0) {
        message = errBody.error;
      }
      if (typeof errBody.code === 'string' && errBody.code.length > 0) {
        code = errBody.code;
      }
      if (errBody.activeShift && typeof errBody.activeShift === 'object') {
        activeShift = errBody.activeShift;
      }
    } catch {
      // Ignore invalid JSON error bodies
    }
    if (
      response.status === 401 &&
      code === SESSION_REPLACED_CODE &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(
        new CustomEvent<{ message: string }>(SESSION_REPLACED_EVENT, {
          detail: { message },
        })
      );
    }
    throw new ApiClientError(message, response.status, code, activeShift);
  }

  return (await response.json()) as T;
}

export const api = {
  auth: {
    me: (): Promise<{ user: UserPublic }> =>
      requestJson<{ user: UserPublic }>('/api/auth/me', { method: 'GET' }),
    login: (payload: LoginPayload): Promise<{ user: UserPublic }> =>
      requestJson<{ user: UserPublic }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    logout: (): Promise<{ ok: boolean }> =>
      requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  },
  vehicles: {
    list: (): Promise<{ vehicles: VehicleType[] }> =>
      requestJson<{ vehicles: VehicleType[] }>('/api/master/vehicles', { method: 'GET' }),
    create: (payload: CreateVehiclePayload): Promise<{ vehicle: VehicleType }> =>
      requestJson<{ vehicle: VehicleType }>('/api/master/vehicles', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: number, payload: UpdateVehiclePayload): Promise<{ vehicle: VehicleType }> =>
      requestJson<{ vehicle: VehicleType }>(`/api/master/vehicles/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
  },
  settings: {
    get: (): Promise<AppSettingsResponse> =>
      requestJson<AppSettingsResponse>('/api/master/settings', { method: 'GET' }),
    update: (payload: UpdateAppSettingsPayload): Promise<AppSettingsResponse> =>
      requestJson<AppSettingsResponse>('/api/master/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    resetTransactions: (
      payload: ResetTransactionsPayload
    ): Promise<ResetTransactionsResponse> =>
      requestJson<ResetTransactionsResponse>('/api/master/reset-transactions', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  users: {
    list: (): Promise<{ users: UserPublic[] }> =>
      requestJson<{ users: UserPublic[] }>('/api/users', { method: 'GET' }),
    create: (payload: CreateUserPayload): Promise<{ user: UserPublic }> =>
      requestJson<{ user: UserPublic }>('/api/users', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (id: number, payload: UpdateUserPayload): Promise<{ user: UserPublic }> =>
      requestJson<{ user: UserPublic }>(`/api/users/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
  },
  shifts: {
    list: (params?: {
      date?: string;
      status?: string;
      active_only?: boolean;
    }): Promise<{ activeShift: ShiftRecord | null; shifts: ShiftRecord[] }> => {
      const search = new URLSearchParams();
      if (params?.date) search.set('date', params.date);
      if (params?.status) search.set('status', params.status);
      if (params?.active_only) search.set('active_only', '1');
      const qs = search.toString();
      return requestJson<{ activeShift: ShiftRecord | null; shifts: ShiftRecord[] }>(
        `/api/shifts${qs ? `?${qs}` : ''}`,
        { method: 'GET' }
      );
    },
    open: (payload: OpenShiftPayload): Promise<{ shift: ShiftRecord }> =>
      requestJson<{ shift: ShiftRecord }>('/api/shifts/open', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    close: (id: number, payload: CloseShiftPayload): Promise<{ shift: ShiftRecord }> =>
      requestJson<{ shift: ShiftRecord }>(`/api/shifts/${id}/close`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    verify: (id: number): Promise<{ shift: ShiftRecord }> =>
      requestJson<{ shift: ShiftRecord }>(`/api/shifts/${id}/verify`, {
        method: 'POST',
      }),
  },
  parking: {
    active: (): Promise<{ transactions: ParkingTransaction[] }> =>
      requestJson<{ transactions: ParkingTransaction[] }>('/api/parking/active', {
        method: 'GET',
      }),
    entry: (payload: ParkingEntryPayload): Promise<{ transaction: ParkingTransaction }> =>
      requestJson<{ transaction: ParkingTransaction }>('/api/parking/entry', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    exit: (
      payload: ParkingExitPayload
    ): Promise<{ transaction: ParkingTransaction; activeShift: ShiftRecord | null }> =>
      requestJson<{ transaction: ParkingTransaction; activeShift: ShiftRecord | null }>(
        '/api/parking/exit',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    cancel: (
      payload: CancelParkingPayload
    ): Promise<{ transaction: ParkingTransaction; audit_log: ExceptionAuditLogItem }> =>
      requestJson<{ transaction: ParkingTransaction; audit_log: ExceptionAuditLogItem }>(
        '/api/parking/cancel',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    reprint: (payload: ReprintParkingPayload): Promise<ReprintParkingResponse> =>
      requestJson<ReprintParkingResponse>('/api/parking/reprint', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    exitOfflineClaim: (
      payload: OfflineClaimPayload
    ): Promise<{ transaction: ParkingTransaction; activeShift: ShiftRecord | null }> =>
      requestJson<{ transaction: ParkingTransaction; activeShift: ShiftRecord | null }>(
        '/api/parking/exit-offline-claim',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    lostTicket: (payload: LostTicketPayload): Promise<LostTicketResponse> =>
      requestJson<LostTicketResponse>('/api/parking/lost-ticket', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    bulkCancelDispenser: (
      payload: BulkCancelDispenserPayload
    ): Promise<BulkCancelDispenserResponse> =>
      requestJson<BulkCancelDispenserResponse>('/api/parking/bulk-cancel-dispenser', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  audit: {
    listExceptions: (params?: {
      billing_month?: string;
      action_type?: 'ALL' | ExceptionActionType;
      review_status?: 'ALL' | ExceptionReviewStatus;
      shift_id?: number;
      page?: number;
      limit?: number;
    }): Promise<ExceptionAuditListResponse> => {
      const search = new URLSearchParams();
      if (params?.billing_month) search.set('billing_month', params.billing_month);
      if (params?.action_type && params.action_type !== 'ALL') {
        search.set('action_type', params.action_type);
      }
      if (params?.review_status && params.review_status !== 'ALL') {
        search.set('review_status', params.review_status);
      }
      if (params?.shift_id !== undefined) search.set('shift_id', String(params.shift_id));
      if (params?.page) search.set('page', String(params.page));
      if (params?.limit) search.set('limit', String(params.limit));
      const qs = search.toString();
      return requestJson<ExceptionAuditListResponse>(
        `/api/audit/exceptions${qs ? `?${qs}` : ''}`,
        { method: 'GET' }
      );
    },
    reviewException: (
      id: string,
      payload: ReviewExceptionPayload
    ): Promise<{ item: ExceptionAuditLogItem }> =>
      requestJson<{ item: ExceptionAuditLogItem }>(`/api/audit/exceptions/${id}/review`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    logGateOverride: (
      payload: GateOverridePayload
    ): Promise<{ audit_log: ExceptionAuditLogItem }> =>
      requestJson<{ audit_log: ExceptionAuditLogItem }>('/api/audit/gate-override', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  sync: {
    batch: (payload: SyncBatchPayload): Promise<SyncBatchResponse> =>
      requestJson<SyncBatchResponse>('/api/sync/batch', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  reports: {
    dashboard: (params?: {
      month?: string;
      q?: string;
      vehicle_type_id?: number;
      payment_method?: PaymentMethod | '';
      page?: number;
      pageSize?: number;
    }): Promise<DashboardReportResponse> => {
      const search = new URLSearchParams();
      if (params?.month) search.set('month', params.month);
      if (params?.q && params.q.trim().length > 0) search.set('q', params.q.trim());
      if (params?.vehicle_type_id) search.set('vehicle_type_id', String(params.vehicle_type_id));
      if (params?.payment_method) search.set('payment_method', params.payment_method);
      if (params?.page) search.set('page', String(params.page));
      if (params?.pageSize) search.set('pageSize', String(params.pageSize));
      const qs = search.toString();
      return requestJson<DashboardReportResponse>(
        `/api/reports/dashboard${qs ? `?${qs}` : ''}`,
        { method: 'GET' }
      );
    },
    rollup: (payload: RollupPayload): Promise<RollupResponse> =>
      requestJson<RollupResponse>('/api/reports/rollup', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    purgeableMonths: (): Promise<PurgeableMonthItem[]> =>
      requestJson<PurgeableMonthItem[]>('/api/reports/purgeable-months', {
        method: 'GET',
      }),
    exportMonth: (billingMonth: string): Promise<ExportMonthResponse> => {
      const search = new URLSearchParams({ billing_month: billingMonth });
      return requestJson<ExportMonthResponse>(
        `/api/reports/export-month?${search.toString()}`,
        { method: 'GET' }
      );
    },
    purge: (payload: PurgePayload): Promise<PurgeResponse> =>
      requestJson<PurgeResponse>('/api/reports/purge', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    storageStatus: (): Promise<StorageStatusResponse> =>
      requestJson<StorageStatusResponse>('/api/reports/storage-status', {
        method: 'GET',
      }),
  },
};
