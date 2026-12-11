// Pi Network's Platform API (https://github.com/pi-apps/pi-platform-docs/blob/master/platform_API.md).
// A user is checked with their access token; payments with the app's Server API Key (PI_API_KEY),
// which never leaves the server.

export interface PiUser {
  uid: string
  username?: string
}

/** A payment as the Platform API describes it (PaymentDTO). */
export interface PiPayment {
  identifier: string
  user_uid: string
  amount: number
  memo: string
  metadata: unknown
  direction: 'user_to_app' | 'app_to_user'
  network: string
  status: {
    developer_approved: boolean
    transaction_verified: boolean
    developer_completed: boolean
    cancelled: boolean
    user_cancelled: boolean
  }
  transaction: { txid: string; verified: boolean; _link: string } | null
}

/** What the app needs from Pi; tests pass a fake. */
export interface PiApi {
  me(accessToken: string): Promise<PiUser>
  payment(id: string): Promise<PiPayment>
  approve(id: string): Promise<PiPayment>
  complete(id: string, txid: string): Promise<PiPayment>
  /** Gives up a payment that was never sent, so the person can start a new one. */
  cancel(id: string): Promise<PiPayment>
}

export class PiApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export function piApi(baseUrl = process.env.PI_API_BASE || 'https://api.minepi.com/v2', apiKey = process.env.PI_API_KEY): PiApi {
  const call = async <T>(path: string, authorization: string, body?: unknown): Promise<T> => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) throw new PiApiError(`Pi answered ${response.status}: ${(await response.text()).slice(0, 200)}`, response.status)
    return (await response.json()) as T
  }
  const key = () => {
    if (!apiKey) throw new PiApiError('Pi payments are not set up on this server (PI_API_KEY is missing).', 503)
    return `Key ${apiKey}`
  }
  const id = encodeURIComponent

  return {
    me: (accessToken) => call<PiUser>('/me', `Bearer ${accessToken}`),
    payment: (paymentId) => call<PiPayment>(`/payments/${id(paymentId)}`, key()),
    approve: (paymentId) => call<PiPayment>(`/payments/${id(paymentId)}/approve`, key(), {}),
    complete: (paymentId, txid) => call<PiPayment>(`/payments/${id(paymentId)}/complete`, key(), { txid }),
    cancel: (paymentId) => call<PiPayment>(`/payments/${id(paymentId)}/cancel`, key(), {}),
  }
}
