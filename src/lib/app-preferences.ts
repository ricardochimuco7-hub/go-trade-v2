import { userStorageKey } from './user-storage.ts'
import { notifyUserDataChanged } from './user-data-sync.ts'
import { VOLATILITY_MARKETS, type VolatilitySymbol } from './deriv'

const MARKET_KEY = 'go-trade-v2.default-market.v1'

export function readDefaultMarket(): VolatilitySymbol {
  if (typeof localStorage === 'undefined') return 'R_100'
  try {
    const saved = localStorage.getItem(userStorageKey(MARKET_KEY))
    return VOLATILITY_MARKETS.some((market) => market.symbol === saved) ? saved as VolatilitySymbol : 'R_100'
  } catch { return 'R_100' }
}

export function saveDefaultMarket(symbol: VolatilitySymbol) {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(userStorageKey(MARKET_KEY), symbol); notifyUserDataChanged() } catch { /* Current selection remains available for this session. */ }
}
