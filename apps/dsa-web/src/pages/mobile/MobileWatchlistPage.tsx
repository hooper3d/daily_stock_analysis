import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { LoaderCircle, Plus, Star } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { historyApi } from '../../api/history';
import { toApiErrorMessage } from '../../api/error';
import { systemConfigApi, type WatchlistItem } from '../../api/systemConfig';
import { stocksApi, type StockQuote } from '../../api/stocks';
import { Button, ConfirmDialog, InlineAlert } from '../../components/common';
import { useWatchlist } from '../../hooks/useWatchlist';
import type { StockBarItem } from '../../types/analysis';
import { getLegacyDecisionAction } from '../../utils/decisionAction';
import { normalizeStockCode } from '../../utils/stockCode';

const formatPrice = (price?: number) => {
  if (!price || price <= 0) return '--';
  return price.toFixed(price < 10 ? 3 : 2);
};

const formatChangePercent = (changePercent?: number) => {
  if (changePercent === undefined || changePercent === null) return '--';
  const sign = changePercent > 0 ? '+' : '';
  return `${sign}${changePercent.toFixed(2)}%`;
};

const getQuoteTone = (changePercent?: number) => {
  if (changePercent === undefined || changePercent === null || changePercent === 0) return 'text-foreground';
  return changePercent > 0 ? 'text-danger' : 'text-success';
};

const getAdviceTone = (stock: StockBarItem | undefined, advice: string) => {
  const action = stock?.action || getLegacyDecisionAction(advice);
  if (action === 'buy' || action === 'add') return 'border-danger/25 bg-danger/10 text-danger';
  if (action === 'hold') return 'border-cyan/25 bg-cyan/10 text-cyan';
  if (action === 'watch' || action === 'alert') return 'border-warning/25 bg-warning/10 text-warning';
  if (action === 'reduce' || action === 'sell' || action === 'avoid') {
    return 'border-success/25 bg-success/10 text-success';
  }
  return 'border-border bg-elevated text-secondary-text';
};

const LONG_PRESS_DURATION = 600;
const LONG_PRESS_MOVE_TOLERANCE = 8;
const MOBILE_WATCHLIST_CACHE_KEY = 'dsa.mobile-watchlist.snapshot.v1';

interface MobileWatchlistCache {
  savedAt: number;
  codes: string[];
  stocks: StockBarItem[];
  watchlistItems: WatchlistItem[];
  quotes: Array<[string, StockQuote]>;
}

const readMobileWatchlistCache = (): MobileWatchlistCache | null => {
  try {
    const value = window.localStorage.getItem(MOBILE_WATCHLIST_CACHE_KEY);
    if (!value) return null;
    const parsed = JSON.parse(value) as Partial<MobileWatchlistCache>;
    if (!Array.isArray(parsed.codes)) return null;
    return {
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0,
      codes: parsed.codes,
      stocks: Array.isArray(parsed.stocks) ? parsed.stocks : [],
      watchlistItems: Array.isArray(parsed.watchlistItems) ? parsed.watchlistItems : [],
      quotes: Array.isArray(parsed.quotes) ? parsed.quotes : [],
    };
  } catch {
    return null;
  }
};

const writeMobileWatchlistCache = (snapshot: MobileWatchlistCache) => {
  try {
    window.localStorage.setItem(MOBILE_WATCHLIST_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Cache failure must not block the live watchlist.
  }
};

const MobileWatchlistPage = () => {
  const navigate = useNavigate();
  const watchlist = useWatchlist();
  const [cachedSnapshot] = useState<MobileWatchlistCache | null>(() => readMobileWatchlistCache());
  const [input, setInput] = useState('');
  const [stocks, setStocks] = useState<StockBarItem[]>(() => cachedSnapshot?.stocks || []);
  const [watchlistItems, setWatchlistItems] = useState<WatchlistItem[]>(() => cachedSnapshot?.watchlistItems || []);
  const [quotes, setQuotes] = useState<Map<string, StockQuote>>(
    () => new Map(cachedSnapshot?.quotes || []),
  );
  const [loadingReports, setLoadingReports] = useState(cachedSnapshot === null);
  const [error, setError] = useState<string | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<{ code: string; name: string } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickUntilRef = useRef(0);

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressStartRef.current = null;
  };

  const startLongPress = (
    event: ReactPointerEvent<HTMLButtonElement>,
    target: { code: string; name: string },
  ) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    cancelLongPress();
    pressStartRef.current = { x: event.clientX, y: event.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      pressStartRef.current = null;
      suppressClickUntilRef.current = Date.now() + 800;
      setPendingRemoval(target);
    }, LONG_PRESS_DURATION);
  };

  const handlePressMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = pressStartRef.current;
    if (!start) return;
    if (
      Math.abs(event.clientX - start.x) > LONG_PRESS_MOVE_TOLERANCE
      || Math.abs(event.clientY - start.y) > LONG_PRESS_MOVE_TOLERANCE
    ) {
      cancelLongPress();
    }
  };

  useEffect(() => () => cancelLongPress(), []);

  const displayCodes = useMemo(
    () => (watchlist.isLoading && cachedSnapshot ? cachedSnapshot.codes : watchlist.watchlistCodes),
    [cachedSnapshot, watchlist.isLoading, watchlist.watchlistCodes],
  );

  useEffect(() => {
    let active = true;
    historyApi.getStockBarList({ limit: 200 })
      .then((result) => {
        if (active) setStocks(result.items);
      })
      .catch((err: unknown) => {
        if (active) setError(toApiErrorMessage(err, '暂时无法读取最新报告。'));
      })
      .finally(() => {
        if (active) setLoadingReports(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (displayCodes.length === 0) return;

    let active = true;
    systemConfigApi.getWatchlistItems()
      .then((items) => {
        if (active) setWatchlistItems(items);
      })
      .catch(() => {
        if (active) setWatchlistItems([]);
      });
    return () => {
      active = false;
    };
  }, [displayCodes]);

  useEffect(() => {
    if (displayCodes.length === 0) return;

    let active = true;
    let loading = false;
    const controller = new AbortController();
    const codes = [...displayCodes];

    const loadQuotes = async () => {
      if (loading || document.visibilityState === 'hidden') return;
      loading = true;
      const results = await Promise.all(codes.map(async (code) => {
        try {
          const quote = await stocksApi.getQuote(code, controller.signal);
          return [normalizeStockCode(code), quote] as const;
        } catch {
          return null;
        }
      }));
      if (active) {
        setQuotes((current) => {
          const next = new Map(current);
          results.forEach((entry) => {
            if (entry) next.set(entry[0], entry[1]);
          });
          return next;
        });
      }
      loading = false;
    };

    void loadQuotes();
    const timer = window.setInterval(() => void loadQuotes(), 60_000);
    const handleVisibilityChange = () => void loadQuotes();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [displayCodes]);

  useEffect(() => {
    if (watchlist.isLoading || loadingReports) return;
    const normalizedCodes = new Set(watchlist.watchlistCodes.map(normalizeStockCode));
    writeMobileWatchlistCache({
      savedAt: Date.now(),
      codes: watchlist.watchlistCodes,
      stocks: stocks.filter((item) => normalizedCodes.has(normalizeStockCode(item.stockCode))),
      watchlistItems: watchlistItems.filter((item) => normalizedCodes.has(normalizeStockCode(item.stockCode))),
      quotes: Array.from(quotes.entries()).filter(([code]) => normalizedCodes.has(normalizeStockCode(code))),
    });
  }, [loadingReports, quotes, stocks, watchlist.isLoading, watchlist.watchlistCodes, watchlistItems]);

  const stockMap = useMemo(
    () => new Map(stocks.map((item) => [normalizeStockCode(item.stockCode), item])),
    [stocks],
  );

  const watchlistItemMap = useMemo(
    () => new Map(watchlistItems.map((item) => [normalizeStockCode(item.stockCode), item])),
    [watchlistItems],
  );

  const handleAdd = async () => {
    const code = normalizeStockCode(input);
    if (!/^\d{6}$/.test(code)) {
      setError('请输入 6 位 A 股代码。');
      return;
    }
    setError(null);
    await watchlist.addToWatchlist(code);
    setInput('');
  };

  return (
    <>
      <div className="mobile-lite-page space-y-4 py-2">
      <section className="border-b border-border pb-4">
        <h1 className="text-xl font-semibold text-foreground">我的自选</h1>
        <p className="mt-1 text-sm text-secondary-text">点击个股查看报告，长按可移除。</p>
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <input
            value={input}
            onChange={(event) => setInput(event.target.value.toUpperCase())}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void handleAdd();
            }}
            inputMode="numeric"
            maxLength={6}
            placeholder="输入 6 位股票代码"
            aria-label="股票代码"
            className="h-11 min-w-0 rounded-xl border border-border bg-surface px-3 text-base text-foreground outline-none focus:border-cyan"
          />
          <Button className="h-11 px-4" onClick={() => void handleAdd()} isLoading={watchlist.isActioning}>
            <Plus className="h-4 w-4" />
            添加
          </Button>
        </div>
      </section>

      {error ? <InlineAlert variant="warning" title="提示" message={error} /> : null}
      {watchlist.actionMessage ? <p className="text-sm text-cyan">{watchlist.actionMessage}</p> : null}

      {(watchlist.isLoading || loadingReports) && displayCodes.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-secondary-text">
          <LoaderCircle className="h-4 w-4 animate-spin" />
          正在读取自选
        </div>
      ) : displayCodes.length === 0 ? (
        <div className="py-16 text-center">
          <Star className="mx-auto h-7 w-7 text-muted-text" />
          <p className="mt-3 text-sm font-medium text-foreground">还没有自选股</p>
          <p className="mt-1 text-sm text-secondary-text">输入代码后即可开始跟踪。</p>
        </div>
      ) : (
        <div className="divide-y divide-border border-y border-border">
          {displayCodes.map((code) => {
            const stock = stockMap.get(normalizeStockCode(code));
            const item = watchlistItemMap.get(normalizeStockCode(code));
            const quote = quotes.get(normalizeStockCode(code));
            const stockName = stock?.stockName || item?.stockName || quote?.stockName;
            const advice = stock?.actionLabel?.trim() || stock?.operationAdvice?.trim() || '待分析';
            const adviceTone = getAdviceTone(stock, advice);
            const quoteTone = getQuoteTone(quote?.changePercent);
            const reportUrl = stock?.id
              ? `/reports?stock=${encodeURIComponent(code)}&id=${stock.id}`
              : `/reports?stock=${encodeURIComponent(code)}`;
            return (
              <article key={code} className="relative grid min-h-18 grid-cols-[minmax(0,1.55fr)_0.8fr_0.95fr_auto] items-center gap-2 py-3">
                <button
                  type="button"
                  className="col-span-3 grid min-w-0 touch-manipulation select-none grid-cols-subgrid items-center text-left"
                  aria-label={`查看 ${stockName || code} 报告`}
                  onPointerDown={(event) => startLongPress(event, { code, name: stockName || code })}
                  onPointerMove={handlePressMove}
                  onPointerUp={cancelLongPress}
                  onPointerCancel={cancelLongPress}
                  onContextMenu={(event) => event.preventDefault()}
                  onKeyDown={(event) => {
                    if (event.key === 'Delete') setPendingRemoval({ code, name: stockName || code });
                  }}
                  onClick={() => {
                    if (Date.now() < suppressClickUntilRef.current) return;
                    navigate(reportUrl);
                  }}
                >
                  <span className="min-w-0">
                    <strong className="block truncate text-[15px] font-semibold text-foreground">{stockName || '名称暂不可用'}</strong>
                    <span className="mt-1 flex min-w-0 items-center gap-1.5">
                      <span className="shrink-0 text-xs tabular-nums text-muted-text">{code}</span>
                      <span
                        className={`max-w-20 truncate rounded border px-1.5 py-0.5 text-xs leading-none ${adviceTone}`}
                      >
                        {advice}
                      </span>
                    </span>
                  </span>
                  <strong className={`text-right text-base font-semibold tabular-nums ${quoteTone}`}>
                    {formatPrice(quote?.currentPrice)}
                  </strong>
                  <strong className={`text-right text-base font-semibold tabular-nums ${quoteTone}`}>
                    {formatChangePercent(quote?.changePercent)}
                  </strong>
                </button>
                <Button
                  variant="outline"
                  className="h-11 min-w-14 px-2"
                  aria-label={`分析 ${stockName || code}`}
                  onClick={() => navigate(`/analysis?code=${code}`)}
                >
                  分析
                </Button>
              </article>
            );
          })}
        </div>
      )}
      </div>
      <ConfirmDialog
        isOpen={pendingRemoval !== null}
        title="移除自选股"
        message={pendingRemoval ? `确认将 ${pendingRemoval.name}（${pendingRemoval.code}）从自选股中移除吗？` : ''}
        confirmText="移除"
        isDanger
        confirmDisabled={watchlist.isActioning}
        cancelDisabled={watchlist.isActioning}
        onCancel={() => setPendingRemoval(null)}
        onConfirm={() => {
          if (!pendingRemoval) return;
          void watchlist.removeFromWatchlist(pendingRemoval.code).finally(() => setPendingRemoval(null));
        }}
      />
    </>
  );
};

export default MobileWatchlistPage;
