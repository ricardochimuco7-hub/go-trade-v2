export type ProposalGateState = {
  mode: 'idle' | 'running' | 'stopping' | 'review'
  stake: number | null
}

/**
 * A proposal may only be requested while a configured session is actively
 * running, with an available stake, no pending stop request and no order in
 * flight. Keep this guard shared by the trading loop and its tests.
 */
export function canProposeNextTrade(
  state: ProposalGateState,
  stopRequested: boolean,
  hasOrder: boolean,
  hasSettings: boolean,
) {
  return (
    hasSettings &&
    state.stake !== null &&
    state.mode === 'running' &&
    !stopRequested &&
    !hasOrder
  )
}


/**
 * Select the next Martingale level after a settled trade.
 * Wins (and break-even results) reset immediately; losses advance one level,
 * and a loss at the final configured level starts a new cycle at level one.
 */
export function nextMartingaleStep(currentStep: number, maxSteps: number, result: number) {
  const levels = Math.max(1, Math.floor(maxSteps))
  return result >= 0 || currentStep >= levels ? 1 : Math.max(1, currentStep) + 1
}
