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
 * maxSteps is the number of Gales, excluding the initial stake:
 * maxSteps=2 therefore permits initial stake, Gale 1 and Gale 2.
 * Wins (and break-even results) reset immediately; a loss at Gale 2
 * starts a new cycle at the initial stake.
 */
export function nextMartingaleStep(currentStep: number, maxSteps: number, result: number) {
  const maxGales = Math.max(0, Math.floor(maxSteps))
  return result >= 0 || currentStep > maxGales ? 1 : Math.max(1, currentStep) + 1
}
