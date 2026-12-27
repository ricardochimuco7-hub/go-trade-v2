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


test('robot: four consecutive even digits trigger DIGITODD without requesting tick history', async () => {
  const h = await createHarness()
  try {
    h.session.start({ ...settings, type: 'AUTO', tickWindow: 8, strategies: [{ id: 'evenodd-4', name: 'Par/Ímpar', triggerParity: 'both', sequenceLength: 4, contract: 'OPPOSITE', enabled: true }] })
    assert.equal(h.socket.sent.some((message) => 'ticks_history' in message), false)
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 0)

    for (const quote of [10.02, 10.04, 10.06]) {
      h.socket.emit({ tick: { quote, pip_size: 2 } })
    }
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 0)
    h.socket.emit({ tick: { quote: 10.02, pip_size: 2 } })
    await waitFor(() => h.socket.sent.some((message) => 'proposal' in message))
    assert.equal(lastRequestType(h.socket, 'proposal'), 'DIGITODD')
  } finally {
    h.cleanup()
  }
})

test('robot: four consecutive odd digits trigger DIGITEVEN', async () => {
  const h = await createHarness()
  try {
    h.session.start({ ...settings, type: 'AUTO', strategies: [{ id: 'evenodd-4', name: 'Par/Ímpar', triggerParity: 'both', sequenceLength: 4, contract: 'OPPOSITE', enabled: true }] })
    for (const quote of [10.01, 10.03, 10.05]) {
      h.socket.emit({ tick: { quote, pip_size: 2 } })
    }
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 0)
    h.socket.emit({ tick: { quote: 10.01, pip_size: 2 } })
    await waitFor(() => h.socket.sent.some((message) => 'proposal' in message))
    assert.equal(lastRequestType(h.socket, 'proposal'), 'DIGITEVEN')
  } finally {
    h.cleanup()
  }
})

test('robot: configured five-tick window still validates the four-tick strategy', async () => {
  const h = await createHarness()
  try {
    h.session.start({ ...settings, type: 'AUTO', tickWindow: 5, strategies: [{ id: 'evenodd-4', name: 'Par/Ímpar', triggerParity: 'both', sequenceLength: 4, contract: 'OPPOSITE', enabled: true }] })
    for (const quote of [10.01, 10.03, 10.05]) {
      h.socket.emit({ tick: { quote, pip_size: 2 } })
    }
    assert.equal(h.socket.sent.filter((message) => 'proposal' in message).length, 0)
    h.socket.emit({ tick: { quote: 10.03, pip_size: 2 } })
    await waitFor(() => h.socket.sent.some((message) => 'proposal' in message))
    assert.equal(lastRequestType(h.socket, 'proposal'), 'DIGITEVEN')
  } finally {
    h.cleanup()
  }
})

function lastRequestType(socket, key) {
  return [...socket.sent].reverse().find((message) => key in message)?.contract_type
}
