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
