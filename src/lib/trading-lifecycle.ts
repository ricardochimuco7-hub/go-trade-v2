export type TradingMode = 'idle' | 'running' | 'stopping' | 'review'
export type PendingOrderKind = 'proposal' | 'buy' | 'contract'

/**
 * A stop can discard an unanswered proposal, but must keep tracking a buy
 * already sent to Deriv because it may have created a live contract.
 */
export function stopDisposition(
  orderKind: PendingOrderKind | undefined,
): 'stop-now' | 'wait-for-contract' {
  return orderKind === 'buy' || orderKind === 'contract'
    ? 'wait-for-contract'
    : 'stop-now'
}

/** A confirmed buy must be subscribed even if the operator requested a stop. */
export function shouldWatchConfirmedBuy(mode: TradingMode) {
  return mode === 'running' || mode === 'stopping'
}
