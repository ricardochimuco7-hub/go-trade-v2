import test from 'node:test'
import assert from 'node:assert/strict'

import { TradingSession } from './trading.ts'
import { readStrategyCyclePerformance } from './strategy-cycle-performance.ts'

class FakeWebSocket {
  static OPEN = 1
  static CONNECTING = 0
  static CLOSING = 2
  static CLOSED = 3
  static instances = []

  readyState = FakeWebSocket.CONNECTING
  sent = []
  onopen
  onmessage
  onerror
  onclose

  constructor(url) {
    this.url = url
    FakeWebSocket.instances.push(this)
  }

  open() {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
  }

  send(raw) {
    this.sent.push(JSON.parse(raw))
  }

  emit(message) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }

  close() {
    if (this.readyState === FakeWebSocket.CLOSED) return
    this.readyState = FakeWebSocket.CLOSED
    this.onclose?.()
  }
}

const account = {
  account_id: 'demo-account',
  account_type: 'demo',
  balance: 100,
  currency: 'USD',
}

const settings = {
  initial: 1,
  multiplier: 2,
  maxSteps: 2,
  maxStake: 10,
  maxLosses: 3,
  target: 10,
  limit: 10,
  type: 'DIGITEVEN',
}

async function waitFor(predicate, timeout = 2500) {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('Timed out waiting for simulated Deriv event')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

async function createHarness() {
  const originalFetch = globalThis.fetch
  const originalWebSocket = globalThis.WebSocket
  FakeWebSocket.instances = []
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      data: {
        url: 'wss://api.derivws.com/trading/v1/options/ws/demo?otp=fake-otp',
      },
    }),
  })
  globalThis.WebSocket = FakeWebSocket

  const states = []
  const session = new TradingSession(account, 'fake-token', (state) => {
    states.push({ ...state })
  })
  await waitFor(() => FakeWebSocket.instances.length === 1)
  const socket = FakeWebSocket.instances[0]
  socket.open()
  await waitFor(() => states.at(-1)?.connection === 'ready')

  function lastRequest(key) {
    return [...socket.sent].reverse().find((message) => key in message)
  }

  function confirmProposal() {
    const proposal = lastRequest('proposal')
    assert.ok(proposal, 'proposal request should have been sent')
    socket.emit({
      req_id: proposal.req_id,
      proposal: { id: 'simulated-proposal' },
    })
    const buy = lastRequest('buy')
    assert.ok(buy, 'buy request should follow the proposal')
    return buy
  }

  function confirmBuy(buy, contractId = 7654321) {
    socket.emit({
      req_id: buy.req_id,
      buy: { contract_id: contractId, buy_price: 1, balance_after: 99 },
    })
    const watch = lastRequest('proposal_open_contract')
    assert.ok(watch, 'confirmed buy should be followed by contract subscription')
    assert.equal(watch.contract_id, contractId)
    return watch
  }

  function confirmConfluence(parity = 'odd', epoch = 1) {
    session.updateConfluenceSignal({ latestEpoch: epoch, dominantParity: parity, dominantDigit: parity === 'odd' ? 7 : 8, digitAgreement: 4 }, 'parity')
  }

  function cleanup() {
    session.dispose()
    globalThis.fetch = originalFetch
    globalThis.WebSocket = originalWebSocket
  }

  return { session, socket, states, confirmProposal, confirmBuy, confirmConfluence, cleanup }
}


test('simulated demo: stop during an unanswered proposal prevents a late buy', async () => {
  const h = await createHarness()
  try {
    h.session.startManual(settings, 'DIGITEVEN')
    const proposal = [...h.socket.sent].reverse().find((message) => 'proposal' in message)
    assert.ok(proposal, 'proposal request should have been sent')

    h.session.stop()
    assert.equal(h.states.at(-1).mode, 'idle')
    h.socket.emit({
      req_id: proposal.req_id,
      proposal: { id: 'late-proposal-after-stop' },
    })

    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(h.socket.sent.filter((message) => 'buy' in message).length, 0)
    assert.equal(h.states.at(-1).mode, 'idle')
  } finally {
    h.cleanup()
  }
})

test('simulated demo: confirmed buy is tracked to settlement after operator stops', async () => {
  const h = await createHarness()
  try {
    h.session.startManual(settings, 'DIGITEVEN')
    const buy = h.confirmProposal()
    h.session.stop()
    assert.equal(h.states.at(-1).mode, 'stopping')

    const watch = h.confirmBuy(buy)
    h.socket.emit({
      req_id: watch.req_id,
      proposal_open_contract: { contract_id: 7654321, is_sold: 0 },
    })
    h.socket.emit({
      req_id: watch.req_id,
      subscription: { id: 'contract-subscription' },
      proposal_open_contract: {
        contract_id: 7654321,
        is_sold: 1,
        profit: 0.5,
        sell_time: 1_700_000_000,
      },
    })

    assert.equal(h.states.at(-1).mode, 'idle')
    assert.equal(h.states.at(-1).trades.length, 1)
    assert.equal(h.states.at(-1).trades[0].profit, 0.5)
    assert.match(h.states.at(-1).notice, /parado após o encerramento/)
    assert.equal(h.socket.sent.filter((message) => 'buy' in message).length, 1)
  } finally {
    h.cleanup()
  }
})

test('simulated demo: stopping while a buy is pending still follows a late confirmation', async () => {
  const h = await createHarness()
  try {
    h.session.startManual(settings, 'DIGITODD')
    const buy = h.confirmProposal()
    h.session.stop()

    h.socket.emit({
      req_id: buy.req_id,
      buy: { contract_id: 7654322, buy_price: 1 },
    })
    const watch = [...h.socket.sent].reverse().find((message) => 'proposal_open_contract' in message)
    assert.ok(watch)
    assert.equal(watch.contract_id, 7654322)
    assert.equal(h.states.at(-1).mode, 'stopping')
    assert.equal(h.socket.sent.filter((message) => 'buy' in message).length, 1)
  } finally {
    h.cleanup()
  }
})

test('simulated demo: uncertain buy after disconnect enters review and never resends buy', async () => {
  const h = await createHarness()
  try {
    h.session.startManual(settings, 'DIGITEVEN')
    h.confirmProposal()
    assert.equal(h.socket.sent.filter((message) => 'buy' in message).length, 1)

    h.socket.close()
    await waitFor(() => h.states.at(-1)?.mode === 'review')
    await waitFor(() => FakeWebSocket.instances.length === 2)
    const reconnected = FakeWebSocket.instances[1]
    reconnected.open()
    await waitFor(() => h.states.at(-1)?.connection === 'ready')

    assert.equal(reconnected.sent.filter((message) => 'buy' in message).length, 0)
    assert.equal(h.states.at(-1).mode, 'review')
  } finally {
    h.cleanup()
  }
})

test('simulated demo: reconnect resumes contract tracking without placing another buy', async () => {
  const h = await createHarness()
  try {
    h.session.startManual(settings, 'DIGITODD')
    const buy = h.confirmProposal()
    const watch = h.confirmBuy(buy, 7654323)
    h.socket.emit({
      req_id: watch.req_id,
      proposal_open_contract: { contract_id: 7654323, is_sold: 0 },
    })
    h.socket.close()

    await waitFor(() => h.states.at(-1)?.connection === 'retrying')
    await waitFor(() => FakeWebSocket.instances.length === 2)
    const reconnected = FakeWebSocket.instances[1]
    reconnected.open()
    await waitFor(() => reconnected.sent.some((message) => 'proposal_open_contract' in message))

    assert.equal(reconnected.sent.filter((message) => 'buy' in message).length, 0)
    const resumedWatch = [...reconnected.sent].reverse().find((message) => 'proposal_open_contract' in message)
    reconnected.emit({
      req_id: resumedWatch.req_id,
      subscription: { id: 'resumed-contract-subscription' },
      proposal_open_contract: {
        contract_id: 7654323,
        is_sold: 1,
        profit: 0.25,
        sell_time: 1_700_000_001,
      },
    })

    assert.equal(h.states.at(-1).mode, 'idle')
    assert.equal(h.states.at(-1).trades.length, 1)
    assert.equal(reconnected.sent.filter((message) => 'buy' in message).length, 0)
  } finally {
    h.cleanup()
  }
})


test('robot: three consecutive even last digits trigger an odd contract', async () => {
  const h = await createHarness()
  try {
    h.socket.emit({
      pip_size: 2,
      history: { times: [1, 2], prices: [10.02, 10.02] },
    })
    h.confirmConfluence('odd', 1)
    h.session.start({ ...settings, type: 'AUTO' })
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 0)

    h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
    await waitFor(() => h.socket.sent.some((message) => 'proposal' in message))
    assert.equal(lastRequestType(h.socket, 'proposal'), 'DIGITODD')
  } finally {
    h.cleanup()
  }
})

test('robot: three consecutive odd last digits trigger an even contract', async () => {
  const h = await createHarness()
  try {
    h.socket.emit({
      pip_size: 2,
      history: { times: [1, 2], prices: [10.01, 10.03] },
    })
    h.confirmConfluence('even', 1)
    h.session.start({ ...settings, type: 'AUTO' })
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 0)

    h.socket.emit({ tick: { quote: 10.05, pip_size: 2 } })
    await waitFor(() => h.socket.sent.some((message) => 'proposal' in message))
    assert.equal(lastRequestType(h.socket, 'proposal'), 'DIGITEVEN')
  } finally {
    h.cleanup()
  }
})


test('robot: automatic recovery repeats the same parity signal for three total entries', async () => {
  const h = await createHarness()
  try {
    const parityStrategy = {
      id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even',
      sequenceLength: 2, contract: 'DIGITODD', enabled: true,
    }
    h.socket.emit({ pip_size: 2, history: { times: [1], prices: [10.02] } })
    h.confirmConfluence('odd', 1)
    h.session.start({
      ...settings, maxSteps: 2, maxStake: 10, maxLosses: 5, recoveryMode: 'automatic',
      strategies: [parityStrategy],
    })
    h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 1)

    const expectedStakes = [1, 2, 4]
    for (let index = 0; index < expectedStakes.length; index += 1) {
      const proposal = [...h.socket.sent].reverse().find((message) => 'proposal' in message)
      assert.equal(proposal.contract_type, 'DIGITODD')
      assert.equal(proposal.amount, expectedStakes[index])
      const buy = h.confirmProposal()
      const watch = h.confirmBuy(buy, 7654800 + index)
      h.socket.emit({
        req_id: watch.req_id,
        subscription: { id: 'auto-recovery-' + index },
        proposal_open_contract: {
          contract_id: 7654800 + index, is_sold: 1, profit: -1,
          sell_time: 1_700_500_000 + index,
        },
      })
      if (index < 2) {
        await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === index + 2)
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 3)
    assert.equal(h.states.at(-1).step, 1)
    assert.equal(h.states.at(-1).mode, 'running')
    assert.match(h.states.at(-1).notice, /A aguardar sinal: PAR/)
  } finally {
    h.cleanup()
  }
})

test('robot: confirmed recovery waits for a fresh parity signal after each loss', async () => {
  const h = await createHarness()
  try {
    const parityStrategy = {
      id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even',
      sequenceLength: 2, contract: 'DIGITODD', enabled: true,
    }
    h.socket.emit({ pip_size: 2, history: { times: [1], prices: [10.02] } })
    h.confirmConfluence('odd', 1)
    h.session.start({
      ...settings, maxSteps: 2, maxStake: 10, maxLosses: 5, recoveryMode: 'confirmed',
      strategies: [parityStrategy],
    })
    h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 1)

    const settleLoss = (contractId) => {
      const buy = h.confirmProposal()
      const watch = h.confirmBuy(buy, contractId)
      h.socket.emit({
        req_id: watch.req_id,
        subscription: { id: 'confirmed-' + contractId },
        proposal_open_contract: {
          contract_id: contractId, is_sold: 1, profit: -1, sell_time: 1_700_600_000,
        },
      })
    }
    const proposalCount = () => h.socket.sent.filter((message) => 'proposal' in message).length
    let confluenceEpoch = 1
    const confirmFreshRun = async (expectedCount) => {
      h.confirmConfluence('odd', ++confluenceEpoch)
      h.socket.emit({ tick: { quote: 10.01, pip_size: 2 } })
      h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
      h.socket.emit({ tick: { quote: 10.04, pip_size: 2 } })
      await waitFor(() => proposalCount() === expectedCount)
    }

    settleLoss(7654900)
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(proposalCount(), 1, 'a loss must not trigger an immediate recovery proposal')
    await confirmFreshRun(2)
    assert.equal([...h.socket.sent].reverse().find((message) => 'proposal' in message).amount, 2)

    settleLoss(7654901)
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(proposalCount(), 2, 'the second loss must also wait for a fresh confirmation')
    await confirmFreshRun(3)
    assert.equal([...h.socket.sent].reverse().find((message) => 'proposal' in message).amount, 4)
    assert.equal(h.states.at(-1).step, 3)
  } finally {
    h.cleanup()
  }
})


test('robot: normal recovery advances Gale stake but waits for a fresh confluence confirmation', async () => {
  const h = await createHarness()
  try {
    const parityStrategy = {
      id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even',
      sequenceLength: 2, contract: 'DIGITODD', enabled: true,
    }
    h.socket.emit({ pip_size: 2, history: { times: [1], prices: [10.02] } })
    h.confirmConfluence('odd', 1)
    h.session.start({
      ...settings, maxSteps: 2, maxStake: 10, maxLosses: 5, recoveryMode: 'normal',
      strategies: [parityStrategy],
    })
    h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 1)

    const settleLoss = (contractId) => {
      const buy = h.confirmProposal()
      const watch = h.confirmBuy(buy, contractId)
      h.socket.emit({
        req_id: watch.req_id,
        subscription: { id: 'confirmed-' + contractId },
        proposal_open_contract: {
          contract_id: contractId, is_sold: 1, profit: -1, sell_time: 1_700_600_000,
        },
      })
    }
    const proposalCount = () => h.socket.sent.filter((message) => 'proposal' in message).length
    let confluenceEpoch = 1
    const confirmFreshRun = async (expectedCount) => {
      h.confirmConfluence('odd', ++confluenceEpoch)
      h.socket.emit({ tick: { quote: 10.01, pip_size: 2 } })
      h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
      h.socket.emit({ tick: { quote: 10.04, pip_size: 2 } })
      await waitFor(() => proposalCount() === expectedCount)
    }

    settleLoss(7654900)
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(proposalCount(), 1, 'a loss must not trigger an immediate recovery proposal')
    await confirmFreshRun(2)
    assert.equal([...h.socket.sent].reverse().find((message) => 'proposal' in message).amount, 2)

    settleLoss(7654901)
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(proposalCount(), 2, 'the second loss must also wait for a fresh confirmation')
    await confirmFreshRun(3)
    assert.equal([...h.socket.sent].reverse().find((message) => 'proposal' in message).amount, 4)
    assert.equal(h.states.at(-1).step, 3)
  } finally {
    h.cleanup()
  }
})


test('robot: 3- and 4-tick triggers cannot queue a duplicate entry from one parity run', async () => {
  const h = await createHarness()
  try {
    const strategies = [
      { id: 'even-3', name: '3 pares → Ímpar', triggerParity: 'even', sequenceLength: 3, contract: 'DIGITODD', enabled: true },
      { id: 'even-4', name: '4 pares → Ímpar', triggerParity: 'even', sequenceLength: 4, contract: 'DIGITODD', enabled: true },
    ]
    h.socket.emit({ pip_size: 2, history: { times: [1, 2], prices: [10.02, 10.04] } })
    h.session.start({
      ...settings, maxSteps: 2, maxStake: 10, recoveryMode: 'automatic', strategies,
    })
    h.socket.emit({ tick: { quote: 10.06, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 1)

    // The fourth and fifth ticks arrive while the first contract is active.
    // Their triggers must expire instead of being queued for later execution.
    h.socket.emit({ tick: { quote: 10.08, pip_size: 2 } })
    h.socket.emit({ tick: { quote: 10.10, pip_size: 2 } })
    const buy = h.confirmProposal()
    const watch = h.confirmBuy(buy, 7654950)
    h.socket.emit({
      req_id: watch.req_id,
      subscription: { id: 'single-run-cycle' },
      proposal_open_contract: {
        contract_id: 7654950, is_sold: 1, profit: 0.5, sell_time: 1_700_700_000,
      },
    })
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 1,
      'the 4-tick trigger from the same run must not become a second entry')

    h.socket.emit({ tick: { quote: 10.12, pip_size: 2 } })
    h.socket.emit({ tick: { quote: 10.14, pip_size: 2 } })
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 1,
      'later ticks in the same run cannot replay either trigger')

    // A parity change starts a genuinely new run; its third even tick can signal.
    h.socket.emit({ tick: { quote: 10.15, pip_size: 2 } })
    h.socket.emit({ tick: { quote: 10.16, pip_size: 2 } })
    h.socket.emit({ tick: { quote: 10.18, pip_size: 2 } })
    h.socket.emit({ tick: { quote: 10.20, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 2)
    assert.equal(lastRequestType(h.socket, 'proposal'), 'DIGITODD')
  } finally {
    h.cleanup()
  }
})

test('robot: automatic Martingale recovery keeps one confirmation through the gale and waits after a win', async () => {
  const h = await createHarness()
  try {
    const parityStrategy = {
      id: 'even-3', name: '3 pares → Ímpar', triggerParity: 'even',
      sequenceLength: 3, contract: 'DIGITODD', enabled: true,
    }
    h.socket.emit({ pip_size: 2, history: { times: [1, 2], prices: [10.02, 10.04] } })
    h.confirmConfluence('odd', 1)
    h.session.start({
      ...settings, maxSteps: 2, maxStake: 10, recoveryMode: 'automatic',
      strategies: [parityStrategy],
    })
    h.socket.emit({ tick: { quote: 10.06, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 1)

    // Continue the same run while the first entry is pending.
    h.socket.emit({ tick: { quote: 10.08, pip_size: 2 } })
    const firstBuy = h.confirmProposal()
    const firstWatch = h.confirmBuy(firstBuy, 7654960)
    h.socket.emit({
      req_id: firstWatch.req_id,
      subscription: { id: 'gale-first-loss' },
      proposal_open_contract: {
        contract_id: 7654960, is_sold: 1, profit: -1, sell_time: 1_700_710_000,
      },
    })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 2)
    const gale = [...h.socket.sent].reverse().find((message) => 'proposal' in message)
    assert.equal(gale.contract_type, 'DIGITODD')
    assert.equal(gale.amount, 2)

    // The gale is still the same signal. A win closes the cycle; the same run cannot restart.
    h.socket.emit({ tick: { quote: 10.10, pip_size: 2 } })
    const secondBuy = h.confirmProposal()
    const secondWatch = h.confirmBuy(secondBuy, 7654961)
    h.socket.emit({
      req_id: secondWatch.req_id,
      subscription: { id: 'gale-recovery-win' },
      proposal_open_contract: {
        contract_id: 7654961, is_sold: 1, profit: 0.5, sell_time: 1_700_710_001,
      },
    })
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(h.states.at(-1).step, 1)
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 2,
      'after the recovery win, the bot must wait for a new parity run')
  } finally {
    h.cleanup()
  }
})


test('robot: parity sequence works without confluence when the confluence filter is disabled', async () => {
  const h = await createHarness()
  try {
    const parityStrategy = {
      id: 'even-3', name: '3 pares → Ímpar', triggerParity: 'even',
      sequenceLength: 3, contract: 'DIGITODD', enabled: true,
    }
    h.socket.emit({ pip_size: 2, history: { times: [1, 2], prices: [10.02, 10.04] } })
    h.session.start({ ...settings, strategies: [parityStrategy] })
    h.socket.emit({ tick: { quote: 10.06, pip_size: 2 } })
    await waitFor(() => h.socket.sent.some((message) => 'proposal' in message))
    assert.equal(lastRequestType(h.socket, 'proposal'), 'DIGITODD')
  } finally {
    h.cleanup()
  }
})

test('robot: confluence cannot be selected as the only entry strategy', async () => {
  const h = await createHarness()
  try {
    h.session.start({
      ...settings,
      strategies: [{ id: 'confluence-2h-8h', name: 'Confluência', triggerParity: 'even', sequenceLength: 3, contract: 'DIGITEVEN', enabled: true, kind: 'confluence' }],
    })
    assert.equal(h.states.at(-1).mode, 'idle')
    assert.match(h.states.at(-1).error, /pelo menos uma estratégia de sequência/)
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 0)
  } finally {
    h.cleanup()
  }
})


test('robot: selected confluence must confirm on the trigger tick', async () => {
  const h = await createHarness()
  try {
    const strategies = [
      { id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even', sequenceLength: 2, contract: 'DIGITODD', enabled: true },
      { id: 'confluence-2h-8h', name: 'Confluência 2h-8h', triggerParity: 'even', sequenceLength: 3, contract: 'DIGITEVEN', enabled: true, kind: 'confluence' },
    ]
    h.socket.emit({ pip_size: 2, history: { times: [1], prices: [10.02] } })
    h.session.start({ ...settings, strategies })
    // A confluence update arriving before the trigger tick can validate it.
    h.confirmConfluence('odd', 2)
    h.socket.emit({ tick: { quote: 10.04, pip_size: 2 } })
    await waitFor(() => h.socket.sent.some((message) => 'proposal' in message))
    assert.equal(lastRequestType(h.socket, 'proposal'), 'DIGITODD')
  } finally {
    h.cleanup()
  }
})

test('robot: fresh confluence does not lock a parity sequence to its opposite historical bias', async () => {
  const h = await createHarness()
  try {
    const strategies = [
      { id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even', sequenceLength: 2, contract: 'DIGITODD', enabled: true },
      { id: 'confluence-2h-8h', name: 'Confluência 2h-8h', triggerParity: 'even', sequenceLength: 3, contract: 'DIGITEVEN', enabled: true, kind: 'confluence' },
    ]
    h.socket.emit({ pip_size: 2, history: { times: [1], prices: [10.02] } })
    h.session.start({ ...settings, strategies })
    // The market confluence reports EVEN, while the active run rule signals ODD.
    h.confirmConfluence('even', 2)
    h.socket.emit({ tick: { quote: 10.04, pip_size: 2 } })
    await waitFor(() => h.socket.sent.some((message) => 'proposal' in message))
    assert.equal(lastRequestType(h.socket, 'proposal'), 'DIGITODD')
  } finally {
    h.cleanup()
  }
})

test('robot: without confluence, maximum consecutive losses still pauses the session', async () => {
  const h = await createHarness()
  try {
    const parityStrategy = {
      id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even',
      sequenceLength: 2, contract: 'DIGITODD', enabled: true,
    }
    h.socket.emit({ pip_size: 2, history: { times: [1], prices: [10.02] } })
    h.session.start({ ...settings, maxLosses: 1, strategies: [parityStrategy] })
    h.socket.emit({ tick: { quote: 10.04, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 1)
    const buy = h.confirmProposal()
    const watch = h.confirmBuy(buy, 7654991)
    h.socket.emit({
      req_id: watch.req_id,
      subscription: { id: 'loss-limit-test' },
      proposal_open_contract: { contract_id: 7654991, is_sold: 1, profit: -1, sell_time: 1_700_800_000 },
    })
    assert.equal(h.states.at(-1).mode, 'idle')
    assert.match(h.states.at(-1).notice, /Limite de 1 perdas consecutivas/)
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 1)
  } finally {
    h.cleanup()
  }
})

test('robot: confluence loss limit ends only the recovery cycle and waits for fresh signals', async () => {
  const h = await createHarness()
  try {
    const strategies = [
      { id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even', sequenceLength: 2, contract: 'DIGITODD', enabled: true },
      { id: 'confluence-2h-8h', name: 'Confluência 2h-8h', triggerParity: 'even', sequenceLength: 3, contract: 'DIGITEVEN', enabled: true, kind: 'confluence' },
    ]
    h.socket.emit({ pip_size: 2, history: { times: [1], prices: [10.02] } })
    h.confirmConfluence('odd', 1)
    h.session.start({
      ...settings, maxSteps: 2, maxLosses: 3, recoveryMode: 'automatic', strategies,
    })
    h.socket.emit({ tick: { quote: 10.04, pip_size: 2 } })
    const proposalCount = () => h.socket.sent.filter((message) => 'proposal' in message).length
    await waitFor(() => proposalCount() === 1)

    for (let index = 0; index < 3; index += 1) {
      const buy = h.confirmProposal()
      const watch = h.confirmBuy(buy, 7655100 + index)
      h.socket.emit({
        req_id: watch.req_id,
        subscription: { id: 'confluence-loss-' + index },
        proposal_open_contract: {
          contract_id: 7655100 + index, is_sold: 1, profit: -1,
          sell_time: 1_700_810_000 + index,
        },
      })
      if (index < 2) await waitFor(() => proposalCount() === index + 2)
    }

    assert.equal(h.states.at(-1).mode, 'running')
    assert.equal(h.states.at(-1).step, 1)
    assert.equal(h.states.at(-1).lossStreak, 0)
    assert.match(h.states.at(-1).notice, /Ciclo de recuperação concluído/)
    assert.equal(proposalCount(), 3, 'must not immediately reuse the previous signal')

    // The fresh confluence must arrive before the new trigger tick; late
    // confirmation cannot revive an expired signal from the previous tick.
    h.confirmConfluence('odd', 2)
    h.socket.emit({ tick: { quote: 10.06, pip_size: 2 } })
    await waitFor(() => proposalCount() === 4)
    assert.equal(lastRequestType(h.socket, 'proposal'), 'DIGITODD')
  } finally {
    h.cleanup()
  }
})

test('robot: maximum stake blocks a gale that exceeds the configured cap', async () => {
  const h = await createHarness()
  try {
    const parityStrategy = {
      id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even',
      sequenceLength: 2, contract: 'DIGITODD', enabled: true,
    }
    h.socket.emit({ pip_size: 2, history: { times: [1], prices: [10.02] } })
    h.session.start({ ...settings, maxStake: 1.5, strategies: [parityStrategy] })
    h.socket.emit({ tick: { quote: 10.04, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 1)
    const buy = h.confirmProposal()
    const watch = h.confirmBuy(buy, 7654992)
    h.socket.emit({
      req_id: watch.req_id,
      subscription: { id: 'stake-cap-test' },
      proposal_open_contract: { contract_id: 7654992, is_sold: 1, profit: -1, sell_time: 1_700_800_001 },
    })
    assert.equal(h.states.at(-1).mode, 'idle')
    assert.match(h.states.at(-1).notice, /stake máxima/)
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 1)
  } finally {
    h.cleanup()
  }
})

function lastRequestType(socket, key) {
  return [...socket.sent].reverse().find((message) => key in message)?.contract_type
}


test('IA Híbrida: each 3/4 parity sequence requires matching AI projection and fresh confluence', async () => {
  const cases = [
    { label: '3 pares → Ímpar', prices: [10.02, 10.04], next: 10.06, contract: 'DIGITODD' },
    { label: '3 ímpares → Par', prices: [10.01, 10.03], next: 10.05, contract: 'DIGITEVEN' },
    { label: '4 pares → Ímpar', prices: [10.02, 10.04, 10.06], next: 10.08, contract: 'DIGITODD' },
    { label: '4 ímpares → Par', prices: [10.01, 10.03, 10.05], next: 10.07, contract: 'DIGITEVEN' },
  ]

  for (const [index, scenario] of cases.entries()) {
    const h = await createHarness()
    try {
      h.socket.emit({
        pip_size: 2,
        history: { times: scenario.prices.map((_, i) => i + 1), prices: scenario.prices },
      })
      h.confirmConfluence(scenario.contract === 'DIGITODD' ? 'odd' : 'even', index + 1)
      h.session.updateAiSignal({ type: scenario.contract, epoch: 1_800_000_000 + index, symbol: 'R_100' })
      h.session.startAI({ ...settings, initial: 0.35, multiplier: 2.2, maxSteps: 2, maxStake: 1.69, maxLosses: 3, type: scenario.contract, recoveryMode: 'automatic' })
      h.socket.emit({ tick: { quote: scenario.next, pip_size: 2 } })
      await waitFor(() => h.socket.sent.some(message => 'proposal' in message), 1000)
      assert.equal(lastRequestType(h.socket, 'proposal'), scenario.contract, scenario.label)
    } finally {
      h.cleanup()
    }
  }
})

test('IA Híbrida: confluence that disagrees with the sequence blocks the proposal', async () => {
  const h = await createHarness()
  try {
    h.socket.emit({ pip_size: 2, history: { times: [1, 2], prices: [10.02, 10.04] } })
    h.confirmConfluence('even', 1)
    h.session.updateAiSignal({ type: 'DIGITODD', epoch: 1_800_000_100, symbol: 'R_100' })
    h.session.startAI({ ...settings, initial: 0.35, multiplier: 2.2, maxSteps: 2, maxStake: 1.69, maxLosses: 3, type: 'DIGITODD', recoveryMode: 'automatic' })
    h.socket.emit({ tick: { quote: 10.06, pip_size: 2 } })
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal(h.socket.sent.filter(message => 'proposal' in message).length, 0)
  } finally {
    h.cleanup()
  }
})


test('IA Híbrida: após três operações perdidas, regressa à stake inicial e continua ativa', async () => {
  const h = await createHarness()
  try {
    h.socket.emit({ pip_size: 2, history: { times: [1, 2], prices: [10.02, 10.04] } })
    h.confirmConfluence('odd', 1)
    h.session.updateAiSignal({ type: 'DIGITODD', epoch: 1_800_001_000, symbol: 'R_100' })
    h.session.startAI({
      ...settings, initial: 0.35, multiplier: 2.2, maxSteps: 2,
      maxStake: 1.69, maxLosses: 3, target: 100, limit: 100,
      type: 'DIGITODD', recoveryMode: 'automatic',
    })
    h.socket.emit({ tick: { quote: 10.06, pip_size: 2 } })
    let proposalCount = 1
    let contractId = 7655300

    for (let operation = 0; operation < 3; operation += 1) {
      await waitFor(() => h.socket.sent.filter(message => 'proposal' in message).length === proposalCount)
      const proposal = [...h.socket.sent].reverse().find(message => 'proposal' in message)
      assert.equal(proposal.amount, [0.35, 0.77, 1.69][operation])
      const buy = h.confirmProposal()
      const watch = h.confirmBuy(buy, contractId)
      h.socket.emit({
        req_id: watch.req_id,
        subscription: { id: 'ai-recovery-reset-' + operation },
        proposal_open_contract: {
          contract_id: contractId, is_sold: 1, profit: -1,
          sell_time: 1_700_830_000 + contractId,
        },
      })
      contractId += 1
      if (operation < 2) {
        proposalCount += 1
        await waitFor(() => h.socket.sent.filter(message => 'proposal' in message).length === proposalCount)
      }
    }

    assert.equal(h.states.at(-1).mode, 'running')
    assert.equal(h.states.at(-1).step, 1)
    assert.equal(h.states.at(-1).stake, 0.35)
    assert.equal(h.states.at(-1).lossStreak, 0)
    assert.match(h.states.at(-1).notice, /Stake reposta ao valor inicial/)
    assert.equal(h.socket.sent.filter(message => 'proposal' in message).length, 3)

    // A fresh AI/confluence signal permits the next cycle; it is not paused.
    h.confirmConfluence('odd', 1_800_001_001)
    h.session.updateAiSignal({ type: 'DIGITODD', epoch: 1_800_001_001, symbol: 'R_100' })
    h.socket.emit({ tick: { quote: 10.08, pip_size: 2 } })
    h.socket.emit({ tick: { quote: 10.10, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter(message => 'proposal' in message).length === 4)
    const nextProposal = [...h.socket.sent].reverse().find(message => 'proposal' in message)
    assert.equal(nextProposal.amount, 0.35)
    assert.equal(h.states.at(-1).mode, 'running')
  } finally {
    h.cleanup()
  }
})

test('robot: strategy accuracy uses the net result of the full Martingale cycle', async () => {
  const previousStorage = globalThis.localStorage
  const values = new Map()
  globalThis.localStorage = {
    get length() { return values.size },
    key(index) { return [...values.keys()][index] ?? null },
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
    removeItem(key) { values.delete(key) },
  }
  const h = await createHarness()
  try {
    const parityStrategy = {
      id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even',
      sequenceLength: 2, contract: 'DIGITODD', enabled: true,
    }
    h.socket.emit({ pip_size: 2, history: { times: [1], prices: [10.02] } })
    h.session.start({
      ...settings, maxSteps: 2, maxStake: 10, recoveryMode: 'automatic',
      strategies: [parityStrategy],
    })
    h.socket.emit({ tick: { quote: 10.04, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 1)

    const firstBuy = h.confirmProposal()
    const firstWatch = h.confirmBuy(firstBuy, 7655200)
    h.socket.emit({
      req_id: firstWatch.req_id,
      subscription: { id: 'accuracy-cycle-initial-loss' },
      proposal_open_contract: {
        contract_id: 7655200, is_sold: 1, profit: -1, sell_time: 1_700_820_000,
      },
    })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 2)

    const galeBuy = h.confirmProposal()
    const galeWatch = h.confirmBuy(galeBuy, 7655201)
    h.socket.emit({
      req_id: galeWatch.req_id,
      subscription: { id: 'accuracy-cycle-gale-win' },
      proposal_open_contract: {
        contract_id: 7655201, is_sold: 1, profit: 0.5, sell_time: 1_700_820_001,
      },
    })

    const performance = readStrategyCyclePerformance('demo', 'even-2')
    assert.equal(performance.completed, 1)
    assert.equal(performance.wins, 0, 'a partial Gale recovery must not be counted as a cycle win')
    assert.equal(performance.losses, 1, 'the full cycle net is -0.50')
    assert.equal(performance.accuracy, 0)
  } finally {
    h.cleanup()
    if (previousStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previousStorage
  }
})
