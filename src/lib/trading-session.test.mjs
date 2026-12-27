import test from 'node:test'
import assert from 'node:assert/strict'

import { TradingSession } from './trading.ts'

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
  maxSteps: 3,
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

  function cleanup() {
    session.dispose()
    globalThis.fetch = originalFetch
    globalThis.WebSocket = originalWebSocket
  }

  return { session, socket, states, confirmProposal, confirmBuy, cleanup }
}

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
    h.session.start({ ...settings, type: 'AUTO' })
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 0)

    h.socket.emit({ tick: { quote: 10.05, pip_size: 2 } })
    await waitFor(() => h.socket.sent.some((message) => 'proposal' in message))
    assert.equal(lastRequestType(h.socket, 'proposal'), 'DIGITEVEN')
  } finally {
    h.cleanup()
  }
})


test('robot: a loss immediately repeats the confirmed parity signal through three automatic gales', async () => {
  const h = await createHarness()
  try {
    const parityStrategy = {
      id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even',
      sequenceLength: 2, contract: 'DIGITODD', enabled: true,
    }
    h.socket.emit({
      pip_size: 2,
      history: { times: [1], prices: [10.02] },
    })
    h.session.start({
      ...settings, maxSteps: 4, maxStake: 10,
      strategies: [parityStrategy],
    })
    h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 1)

    const expectedStakes = [1, 2, 4, 8]
    for (let index = 0; index < expectedStakes.length; index += 1) {
      const proposal = [...h.socket.sent].reverse().find((message) => 'proposal' in message)
      assert.equal(proposal.contract_type, 'DIGITODD')
      assert.equal(proposal.amount, expectedStakes[index])
      const buy = h.confirmProposal()
      const contractId = 7654400 + index
      const watch = h.confirmBuy(buy, contractId)
      h.socket.emit({
        req_id: watch.req_id,
        subscription: { id: 'recovery-' + index },
        proposal_open_contract: {
          contract_id: contractId, is_sold: 1, profit: -1,
          sell_time: 1_700_100_000 + index,
        },
      })

      if (index < 3) {
        await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === index + 2)
      } else {
        await new Promise((resolve) => setTimeout(resolve, 40))
        assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 4,
          'after the third gale loss, wait for a fresh confirmation')
        assert.equal(h.states.at(-1).step, 1)
      }
    }

    // The completed recovery must not reuse the old signal or queued ticks.
    h.socket.emit({ tick: { quote: 10.01, pip_size: 2 } })
    h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
    h.socket.emit({ tick: { quote: 10.04, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 5)
    const next = [...h.socket.sent].reverse().find((message) => 'proposal' in message)
    assert.equal(next.contract_type, 'DIGITODD')
    assert.equal(next.amount, 1)
  } finally {
    h.cleanup()
  }
})


test('robot: confirmed recovery waits for a fresh parity signal before each next entry', async () => {
  const h = await createHarness()
  try {
    const parityStrategy = {
      id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even',
      sequenceLength: 2, contract: 'DIGITODD', enabled: true,
    }
    h.socket.emit({
      pip_size: 2,
      history: { times: [1], prices: [10.02] },
    })
    h.session.start({
      ...settings, maxSteps: 3, maxStake: 10, recoveryMode: 'confirmed',
      strategies: [parityStrategy],
    })
    h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 1)

    const settleLoss = (contractId, timestamp) => {
      const buy = h.confirmProposal()
      const watch = h.confirmBuy(buy, contractId)
      h.socket.emit({
        req_id: watch.req_id,
        subscription: { id: 'confirmed-' + contractId },
        proposal_open_contract: {
          contract_id: contractId, is_sold: 1, profit: -1, sell_time: timestamp,
        },
      })
    }

    settleLoss(7654700, 1_700_400_000)
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 1,
      'a loss must not trigger an immediate recovery proposal')

    // A new run of two even ticks creates a fresh confirmation.
    h.socket.emit({ tick: { quote: 10.01, pip_size: 2 } })
    h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
    h.socket.emit({ tick: { quote: 10.04, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 2)
    assert.equal([...h.socket.sent].reverse().find((message) => 'proposal' in message).amount, 2)

    settleLoss(7654701, 1_700_400_001)
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 2,
      'the second loss must also wait for a fresh confirmation')

    h.socket.emit({ tick: { quote: 10.03, pip_size: 2 } })
    h.socket.emit({ tick: { quote: 10.06, pip_size: 2 } })
    h.socket.emit({ tick: { quote: 10.08, pip_size: 2 } })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 3)
    assert.equal([...h.socket.sent].reverse().find((message) => 'proposal' in message).amount, 4)
    assert.equal(h.states.at(-1).step, 3)
  } finally {
    h.cleanup()
  }
})

test('robot: a winning initial confirmation does not start a gale', async () => {
  const h = await createHarness()
  try {
    const parityStrategy = {
      id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even',
      sequenceLength: 2, contract: 'DIGITODD', enabled: true,
    }
    h.socket.emit({
      pip_size: 2,
      history: { times: [1], prices: [10.02] },
    })
    h.session.start({
      ...settings, maxSteps: 4, maxStake: 10,
      strategies: [parityStrategy],
    })
    h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
    await waitFor(() => h.socket.sent.some((message) => 'proposal' in message))
    const buy = h.confirmProposal()
    const watch = h.confirmBuy(buy, 7654500)
    h.socket.emit({
      req_id: watch.req_id,
      subscription: { id: 'winning-contract' },
      proposal_open_contract: {
        contract_id: 7654500, is_sold: 1, profit: 0.5,
        sell_time: 1_700_200_000,
      },
    })
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 1)
    assert.equal(h.states.at(-1).step, 1)
    assert.equal(h.states.at(-1).trades[0].profit, 0.5)
  } finally {
    h.cleanup()
  }
})


test('robot: the configured maximum stake blocks an oversized next gale', async () => {
  const h = await createHarness()
  try {
    const parityStrategy = {
      id: 'even-2', name: '2 pares → Ímpar', triggerParity: 'even',
      sequenceLength: 2, contract: 'DIGITODD', enabled: true,
    }
    h.socket.emit({
      pip_size: 2,
      history: { times: [1], prices: [10.02] },
    })
    h.session.start({
      ...settings, maxSteps: 4, maxStake: 2.5,
      strategies: [parityStrategy],
    })
    h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
    await waitFor(() => h.socket.sent.some((message) => 'proposal' in message))

    const firstBuy = h.confirmProposal()
    const firstWatch = h.confirmBuy(firstBuy, 7654600)
    h.socket.emit({
      req_id: firstWatch.req_id,
      proposal_open_contract: {
        contract_id: 7654600, is_sold: 1, profit: -1, sell_time: 1_700_300_000,
      },
    })
    await waitFor(() => h.socket.sent.filter((message) => 'proposal' in message).length === 2)
    const galeBuy = h.confirmProposal()
    const galeWatch = h.confirmBuy(galeBuy, 7654601)
    h.socket.emit({
      req_id: galeWatch.req_id,
      proposal_open_contract: {
        contract_id: 7654601, is_sold: 1, profit: -1, sell_time: 1_700_300_001,
      },
    })

    assert.equal(h.states.at(-1).mode, 'idle')
    assert.match(h.states.at(-1).notice, /stake ultrapassa o máximo definido/)
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 2)
  } finally {
    h.cleanup()
  }
})

function lastRequestType(socket, key) {
  return [...socket.sent].reverse().find((message) => key in message)?.contract_type
}
