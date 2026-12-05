/**
 * Centralized API client for ROYYA WATCH FastAPI Backend.
 * Backend address configured via NEXT_PUBLIC_API_URL.
 */

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'
).replace(/\/+$/, '')

export type SystemData = {
  temperature: number
  turbidity: number
  dissolved_oxygen: number
  mode: 'AUTO' | 'MANUAL'
  aerator_state: 'ON' | 'OFF'
  mock_do_enabled?: boolean
  do_low_threshold?: number
  do_recovery_threshold?: number
  turbidity_raw?: number
  turbidity_rate?: number
  turbidity_trend?: 'rising_fast' | 'rising' | 'stable' | 'falling'
}

export const DEFAULT_DO_LOW = 5.0
export const DEFAULT_DO_RECOVERY = 6.0

/**
 * Current AUTO aerator DO thresholds (set from the dashboard, sent by the backend
 * with every /api/data reading). Falls back to 5.0 / 6.0 until data arrives.
 */
export function doThresholds(data?: SystemData | null) {
  const doLo = data?.do_low_threshold ?? DEFAULT_DO_LOW
  const doHi = data?.do_recovery_threshold ?? DEFAULT_DO_RECOVERY
  return { doLo, doHi, doLoT: doLo.toFixed(1), doHiT: doHi.toFixed(1) }
}

export type ThresholdsResponse = {
  do_low: number
  do_recovery: number
}

export type AeratorStateResponse = {
  mode: 'AUTO' | 'MANUAL'
  state: 'ON' | 'OFF'
}

export type MockDOResponse = {
  mock_do_enabled: boolean
  dissolved_oxygen: number
  mode: 'AUTO' | 'MANUAL'
  aerator_state: 'ON' | 'OFF'
}

export type HealthCheckResponse = {
  message: string
  status: string
}

export class ApiError extends Error {
  status?: number
  isNetworkError: boolean

  constructor(message: string, status?: number, isNetworkError: boolean = false) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.isNetworkError = isNetworkError
  }
}

async function request<T>(path: string, options: RequestInit = {}, timeoutMs = 4500): Promise<T> {
  const url = `${API_BASE_URL}${path}`
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(options.headers || {}),
      },
    })

    clearTimeout(timeoutId)

    if (!res.ok) {
      let errorMessage = `Server error (${res.status} ${res.statusText})`
      try {
        const errorJson = await res.json()
        if (errorJson && typeof errorJson === 'object') {
          errorMessage = errorJson.detail || errorJson.message || errorMessage
        }
      } catch {
        // Fallback to res.statusText
      }
      throw new ApiError(errorMessage, res.status)
    }

    const data = await res.json()
    return data as T
  } catch (err: unknown) {
    clearTimeout(timeoutId)
    if (err instanceof ApiError) {
      throw err
    }

    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Request timed out connecting to backend', 408, true)
    }

    const message = err instanceof Error ? err.message : 'Unknown network failure'
    throw new ApiError(`Backend unreachable: ${message}`, undefined, true)
  }
}

/**
 * Fetch current system sensor readings and aerator state.
 * GET /api/data
 */
export async function getSystemData(): Promise<SystemData> {
  return request<SystemData>('/api/data')
}

/**
 * Fetch current aerator mode and physical relay state.
 * GET /api/aerator/state
 */
export async function getAeratorState(): Promise<AeratorStateResponse> {
  return request<AeratorStateResponse>('/api/aerator/state')
}

/**
 * Update system aerator mode (AUTO or MANUAL).
 * POST /api/aerator/mode
 */
export async function setAeratorMode(mode: 'AUTO' | 'MANUAL'): Promise<AeratorStateResponse> {
  return request<AeratorStateResponse>('/api/aerator/mode', {
    method: 'POST',
    body: JSON.stringify({ mode }),
  })
}

/**
 * Manually turn aerator ON or OFF.
 * Backend only permits this when mode is MANUAL.
 * POST /api/aerator/manual
 */
export async function setManualAerator(state: 'ON' | 'OFF'): Promise<AeratorStateResponse> {
  return request<AeratorStateResponse>('/api/aerator/manual', {
    method: 'POST',
    body: JSON.stringify({ state }),
  })
}

/**
 * Verify backend root health check.
 * GET /
 */
export async function checkBackendHealth(): Promise<HealthCheckResponse> {
  return request<HealthCheckResponse>('/')
}

/**
 * Configure mock DO override mode for simulation.
 * POST /api/mock/do
 */
export async function setMockDO(
  enabled: boolean,
  dissolved_oxygen: number
): Promise<MockDOResponse> {
  return request<MockDOResponse>('/api/mock/do', {
    method: 'POST',
    body: JSON.stringify({ enabled, dissolved_oxygen }),
  })
}

/**
 * Set the DO levels AUTO mode uses: aerator ON below do_low, OFF above do_recovery.
 * POST /api/settings/thresholds
 */
export async function setDoThresholds(
  do_low: number,
  do_recovery: number
): Promise<ThresholdsResponse> {
  return request<ThresholdsResponse>('/api/settings/thresholds', {
    method: 'POST',
    body: JSON.stringify({ do_low, do_recovery }),
  })
}
