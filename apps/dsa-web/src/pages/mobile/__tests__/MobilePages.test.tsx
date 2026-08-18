import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { analysisApi } from '../../../api/analysis';
import { historyApi } from '../../../api/history';
import { systemConfigApi } from '../../../api/systemConfig';
import { stocksApi } from '../../../api/stocks';
import { UiLanguageProvider } from '../../../contexts/UiLanguageContext';
import { MobileLiteShell } from '../../../components/layout/MobileLiteShell';
import MobileAnalysisPage from '../MobileAnalysisPage';
import MobileReportsPage from '../MobileReportsPage';
import MobileWatchlistPage from '../MobileWatchlistPage';

vi.mock('../../../api/analysis', () => ({
  analysisApi: {
    analyzeAsync: vi.fn(),
    triggerMarketReview: vi.fn(),
    getTasks: vi.fn(),
    getStatus: vi.fn(),
    getTaskFlow: vi.fn(),
  },
}));

vi.mock('../../../api/history', () => ({
  historyApi: {
    getList: vi.fn(),
    getDetail: vi.fn(),
    getStockBarList: vi.fn(),
  },
}));

vi.mock('../../../api/systemConfig', () => ({
  systemConfigApi: {
    getWatchlist: vi.fn(),
    getWatchlistItems: vi.fn(),
    addToWatchlist: vi.fn(),
    removeFromWatchlist: vi.fn(),
  },
}));

vi.mock('../../../api/stocks', () => ({
  stocksApi: {
    getQuote: vi.fn(),
  },
}));

vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ authEnabled: false, logout: vi.fn() }),
}));

const renderPage = (page: React.ReactNode, initialEntry = '/') => render(
  <UiLanguageProvider>
    <MemoryRouter initialEntries={[initialEntry]}>{page}</MemoryRouter>
  </UiLanguageProvider>,
);

const LocationProbe = () => {
  const location = useLocation();
  return <span data-testid="location">{`${location.pathname}${location.search}`}</span>;
};

describe('mobile lite pages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.mocked(historyApi.getStockBarList).mockResolvedValue({ total: 0, items: [] });
    vi.mocked(historyApi.getList).mockResolvedValue({ total: 0, page: 1, limit: 50, items: [] });
    vi.mocked(systemConfigApi.getWatchlist).mockResolvedValue([]);
    vi.mocked(systemConfigApi.getWatchlistItems).mockResolvedValue([]);
    vi.mocked(systemConfigApi.addToWatchlist).mockResolvedValue(['600519']);
    vi.mocked(systemConfigApi.removeFromWatchlist).mockResolvedValue([]);
    vi.mocked(stocksApi.getQuote).mockResolvedValue({
      stockCode: '002648',
      stockName: '卫星化学',
      currentPrice: 25.77,
      change: 0.51,
      changePercent: 2.02,
    });
    vi.mocked(analysisApi.getTasks).mockResolvedValue({ total: 0, pending: 0, processing: 0, tasks: [] });
    vi.mocked(analysisApi.analyzeAsync).mockResolvedValue({ taskId: 'task-1', status: 'pending' });
    vi.mocked(analysisApi.getStatus).mockResolvedValue({ taskId: 'task-1', status: 'processing', progress: 50 });
    vi.mocked(analysisApi.getTaskFlow).mockResolvedValue({
      taskId: 'task-1',
      traceId: 'trace-1',
      stockCode: '300037',
      stockName: '新宙邦',
      status: 'running',
      summary: {
        elapsedMs: 12_000,
        failedAttempts: 0,
        fallbackCount: 0,
        model: 'gpt-5.6-terra',
        dataSourceCount: 1,
        eventCount: 1,
      },
      lanes: [],
      nodes: [],
      edges: [],
      events: [],
      generatedAt: '2026-08-18T10:00:12Z',
    });
    vi.mocked(analysisApi.triggerMarketReview).mockResolvedValue({ status: 'accepted', message: '已提交', sendNotification: false, region: 'cn' });
  });

  it('renders cached watchlist data while live requests are still pending', async () => {
    let resolveWatchlist: ((codes: string[]) => void) | undefined;
    let resolveReports: ((result: { total: number; items: [] }) => void) | undefined;
    vi.mocked(systemConfigApi.getWatchlist).mockImplementation(() => new Promise((resolve) => {
      resolveWatchlist = resolve;
    }));
    vi.mocked(historyApi.getStockBarList).mockImplementation(() => new Promise((resolve) => {
      resolveReports = resolve;
    }));
    window.localStorage.setItem('dsa.mobile-watchlist.snapshot.v1', JSON.stringify({
      savedAt: Date.now(),
      codes: ['002648'],
      stocks: [{
        id: 7,
        stockCode: '002648',
        stockName: '卫星化学',
        operationAdvice: '持有',
        action: 'hold',
        analysisCount: 1,
      }],
      watchlistItems: [{ stockCode: '002648', stockName: '卫星化学' }],
      quotes: [['002648', {
        stockCode: '002648',
        stockName: '卫星化学',
        currentPrice: 25.8,
        changePercent: 2.14,
      }]],
    }));

    renderPage(<MobileWatchlistPage />);

    expect(screen.getByText('卫星化学')).toBeVisible();
    expect(screen.getByText('25.80')).toBeVisible();
    expect(screen.getByText('+2.14%')).toBeVisible();
    expect(screen.queryByText('正在读取自选')).not.toBeInTheDocument();

    await act(async () => {
      resolveWatchlist?.(['002648']);
      resolveReports?.({ total: 0, items: [] });
    });
  });

  it('adds a valid A-share code from the watchlist page', async () => {
    renderPage(<MobileWatchlistPage />);

    fireEvent.change(screen.getByLabelText('股票代码'), { target: { value: '600519' } });
    fireEvent.click(screen.getByRole('button', { name: '添加' }));

    await waitFor(() => expect(systemConfigApi.addToWatchlist).toHaveBeenCalledWith('600519'));
  });

  it('shows real-time quote data with red-up coloring and no latest-report button', async () => {
    vi.mocked(systemConfigApi.getWatchlist).mockResolvedValue(['002648']);
    vi.mocked(systemConfigApi.getWatchlistItems).mockResolvedValue([
      { stockCode: '002648', stockName: '卫星化学' },
    ]);

    renderPage(<MobileWatchlistPage />);

    expect(await screen.findByText('卫星化学')).toBeInTheDocument();
    expect(await screen.findByText('25.77')).toHaveClass('text-danger');
    expect(screen.getByText('+2.02%')).toHaveClass('text-danger');
    expect(screen.queryByRole('button', { name: /最新报告/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '分析 卫星化学' })).toHaveClass('h-11');
  });

  it('shows the latest advice and requires long-press confirmation before removal', async () => {
    vi.mocked(systemConfigApi.getWatchlist).mockResolvedValue(['002648']);
    vi.mocked(systemConfigApi.getWatchlistItems).mockResolvedValue([
      { stockCode: '002648', stockName: '卫星化学' },
    ]);
    vi.mocked(historyApi.getStockBarList).mockResolvedValue({
      total: 1,
      items: [{
        id: 7,
        stockCode: '002648',
        stockName: '卫星化学',
        operationAdvice: '持有',
        action: 'hold',
        analysisCount: 1,
      }],
    });

    renderPage(<MobileWatchlistPage />);

    const quoteRow = await screen.findByRole('button', { name: '查看 卫星化学 报告' });
    expect(screen.getByText('持有')).toHaveClass('text-cyan');
    expect(screen.queryByRole('button', { name: '移除 卫星化学' })).not.toBeInTheDocument();

    fireEvent.pointerDown(quoteRow, { pointerType: 'touch', clientX: 20, clientY: 20 });

    expect(await screen.findByText('确认将 卫星化学（002648）从自选股中移除吗？', {}, { timeout: 1_000 })).toBeInTheDocument();
    fireEvent.pointerUp(quoteRow, { pointerType: 'touch', clientX: 20, clientY: 20 });
    fireEvent.click(screen.getByRole('button', { name: '移除' }));

    await waitFor(() => expect(systemConfigApi.removeFromWatchlist).toHaveBeenCalledWith('002648'));
  });

  it('colors analysis advice by action', async () => {
    vi.mocked(systemConfigApi.getWatchlist).mockResolvedValue(['600519', '300750', '002648', '000001']);
    vi.mocked(historyApi.getStockBarList).mockResolvedValue({
      total: 4,
      items: [
        { id: 1, stockCode: '600519', action: 'buy', actionLabel: '买入', analysisCount: 1 },
        { id: 2, stockCode: '300750', action: 'hold', actionLabel: '持有', analysisCount: 1 },
        { id: 3, stockCode: '002648', action: 'watch', actionLabel: '观望', analysisCount: 1 },
        { id: 4, stockCode: '000001', action: 'sell', actionLabel: '卖出', analysisCount: 1 },
      ],
    });

    renderPage(<MobileWatchlistPage />);

    expect(await screen.findByText('买入')).toHaveClass('text-danger');
    expect(screen.getByText('持有')).toHaveClass('text-cyan');
    expect(screen.getByText('观望')).toHaveClass('text-warning');
    expect(screen.getByText('卖出')).toHaveClass('text-success');
  });

  it('opens the latest report when the stock quote row is selected', async () => {
    vi.mocked(systemConfigApi.getWatchlist).mockResolvedValue(['002648']);
    vi.mocked(systemConfigApi.getWatchlistItems).mockResolvedValue([
      { stockCode: '002648', stockName: '卫星化学' },
    ]);
    vi.mocked(historyApi.getStockBarList).mockResolvedValue({
      total: 1,
      items: [{ id: 7, stockCode: '002648', stockName: '卫星化学', analysisCount: 1 }],
    });

    renderPage(<><MobileWatchlistPage /><LocationProbe /></>);

    fireEvent.click(await screen.findByRole('button', { name: '查看 卫星化学 报告' }));

    expect(screen.getByTestId('location')).toHaveTextContent('/reports?stock=002648&id=7');
  });

  it('submits one stock analysis without notification', async () => {
    renderPage(<MobileAnalysisPage />, '/analysis?code=600519');

    const input = screen.getByLabelText('股票代码');
    const submit = screen.getByRole('button', { name: '分析' });
    expect(input.parentElement).toContainElement(submit);
    fireEvent.click(submit);

    await waitFor(() => expect(analysisApi.analyzeAsync).toHaveBeenCalledWith(expect.objectContaining({
      stockCode: '600519',
      notify: false,
      reportLanguage: 'zh',
    })));
  });

  it('shows the submitted task failure instead of leaving a stale accepted notice', async () => {
    vi.mocked(analysisApi.getStatus).mockResolvedValue({
      taskId: 'task-1',
      status: 'failed',
      error: 'All LLM models failed. Last error: LLM returned empty response',
    });
    renderPage(<MobileAnalysisPage />, '/analysis?code=300037');

    fireEvent.click(screen.getByRole('button', { name: '分析' }));

    expect(await screen.findByText('300037 分析失败：AI 模型未返回有效内容，请稍后重新分析。')).toBeInTheDocument();
    expect(screen.queryByText('300037 已提交，完成后会显示在下方报告中。')).not.toBeInTheDocument();
  });

  it('refreshes reports when the submitted task completes', async () => {
    vi.mocked(analysisApi.getStatus).mockResolvedValue({
      taskId: 'task-1',
      status: 'completed',
      progress: 100,
    });
    renderPage(<MobileAnalysisPage />, '/analysis?code=300037');

    fireEvent.click(screen.getByRole('button', { name: '分析' }));

    expect(await screen.findByText('300037 分析完成，新报告已生成。')).toBeInTheDocument();
    await waitFor(() => expect(historyApi.getList).toHaveBeenCalledTimes(2));
  });

  it('shows a persisted restart interruption instead of silently dropping the task', async () => {
    vi.mocked(analysisApi.getTasks).mockResolvedValue({
      total: 1,
      pending: 0,
      processing: 0,
      tasks: [{
        taskId: 'task-interrupted',
        stockCode: '300037',
        stockName: '新宙邦',
        status: 'interrupted',
        progress: 48,
        reportType: 'detailed',
        createdAt: '2026-08-18T10:00:00Z',
        error: '服务重启时任务仍在执行，请重新提交分析',
      }],
    });

    renderPage(<MobileAnalysisPage />, '/analysis');

    expect(await screen.findByText('分析已中断')).toBeInTheDocument();
    expect(screen.getByText('新宙邦 因服务重启中断，请重新提交分析。')).toBeInTheDocument();
  });

  it('shows the current model in the active analysis row', async () => {
    vi.mocked(analysisApi.getTasks).mockResolvedValue({
      total: 1,
      pending: 0,
      processing: 1,
      tasks: [{
        taskId: 'task-codex',
        stockCode: '159611',
        stockName: '电力ETF',
        status: 'processing',
        progress: 68,
        reportType: 'detailed',
        modelName: 'gpt-5.6-sol',
        createdAt: '2026-08-18T10:00:00Z',
      }],
    });

    renderPage(<MobileAnalysisPage />, '/analysis?code=159611');

    expect(await screen.findByText(/gpt-5.6-sol/)).toBeInTheDocument();
    expect(screen.getByText('多维分析')).toBeInTheDocument();
    expect(screen.getByText('技术趋势')).toBeInTheDocument();
    expect(screen.getByText('多空研判')).toBeInTheDocument();
    expect(screen.getByText('建议报告')).toBeInTheDocument();
    await waitFor(() => expect(analysisApi.getTaskFlow).toHaveBeenCalledWith('task-codex'));
  });

  it('turns a completed analysis into an expandable funnel and final recommendation', async () => {
    vi.mocked(analysisApi.getStatus).mockResolvedValue({
      taskId: 'task-1',
      status: 'completed',
      progress: 100,
      result: {
        queryId: 'query-12',
        stockCode: '002648',
        stockName: '卫星化学',
        createdAt: '2026-08-18T10:05:00Z',
        report: {
          meta: {
            id: 12,
            queryId: 'query-12',
            stockCode: '002648',
            stockName: '卫星化学',
            reportType: 'detailed',
            createdAt: '2026-08-18T10:05:00Z',
            modelUsed: 'gpt-5.6-terra',
          },
          summary: {
            analysisSummary: '趋势偏多，但量能仍需进一步确认。',
            operationAdvice: '持有观察',
            action: 'hold',
            trendPrediction: '偏多',
            sentimentScore: 73,
          },
          details: {
            rawResult: {
              confidenceLevel: '中',
              technicalAnalysis: '均线保持多头排列，价格位于 MA5 附近。',
              volumeAnalysis: '成交量温和放大，尚未出现过热。',
              fundamentalAnalysis: '盈利保持增长，但估值处于中等区间。',
              newsSummary: '近期公告和新闻整体中性。',
              sectorPosition: '化工板块强度位于市场前列。',
              dashboard: {
                dataPerspective: {
                  chipStructure: { chipHealth: '健康', profitRatio: 65.4, concentration: 8.5 },
                },
                intelligence: {
                  positiveCatalysts: ['行业景气改善'],
                  riskAlerts: ['量能不足可能导致突破失败'],
                },
                signalAttribution: {
                  technicalIndicators: 82,
                  fundamentals: 68,
                  newsSentiment: 55,
                  marketConditions: 76,
                  strongestBullishSignal: '均线多头排列',
                  strongestBearishSignal: '突破量能仍不足',
                },
              },
            },
            analysisContextPackOverview: {
              packVersion: 'v1',
              subject: { code: '002648', stockName: '卫星化学' },
              createdAt: '2026-08-18T10:05:00Z',
              blocks: [
                { key: 'technical', label: '技术', status: 'available', source: 'Tushare', warnings: [], missingReasons: [] },
                { key: 'news', label: '新闻', status: 'available', source: 'AkShare', warnings: [], missingReasons: [] },
              ],
              counts: { available: 2, missing: 0, notSupported: 0, fallback: 0, stale: 0, estimated: 0, partial: 0, fetchFailed: 0 },
              dataQuality: { overallScore: 95, level: 'good', blockScores: {}, limitations: [] },
              warnings: [],
              metadata: {},
            },
          },
        },
      },
    });

    renderPage(<><MobileAnalysisPage /><LocationProbe /></>, '/analysis?code=002648');
    fireEvent.click(screen.getByRole('button', { name: '分析' }));

    expect(await screen.findByText('持有观察')).toBeInTheDocument();
    expect(screen.getByText('数据质量 95')).toBeInTheDocument();
    expect(screen.getByText('均线多头排列')).toBeInTheDocument();
    expect(screen.getByText('突破量能仍不足')).toBeInTheDocument();

    fireEvent.click(screen.getByText('技术趋势').closest('button')!);
    const detail = screen.getByText('技术趋势结果').closest('#analysis-dimension-detail') as HTMLElement;
    expect(detail).toBeInTheDocument();
    expect(within(detail).getByText('均线保持多头排列，价格位于 MA5 附近。')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '查看完整报告' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/reports?id=12');
  });

  it('starts a screening stock analysis from URL parameters', async () => {
    renderPage(
      <><MobileAnalysisPage /><LocationProbe /></>,
      '/analysis?code=300189&name=%E7%A5%9E%E5%86%9C%E7%A7%8D%E4%B8%9A&auto=1&source=screening_hotspot&skill=hot_theme',
    );

    await waitFor(() => expect(analysisApi.analyzeAsync).toHaveBeenCalledWith(expect.objectContaining({
      stockCode: '300189',
      stockName: '神农种业',
      selectionSource: 'screening_hotspot',
      skills: ['hot_theme'],
      notify: false,
    })));
    expect(screen.getByLabelText('股票代码')).toHaveValue('300189');
    expect(screen.getByTestId('location')).not.toHaveTextContent('auto=1');
  });

  it('replaces completed tasks with report history on the analysis page', async () => {
    vi.mocked(analysisApi.getTasks).mockResolvedValue({
      total: 1,
      pending: 0,
      processing: 0,
      tasks: [{
        taskId: 'task-1',
        stockCode: '002648',
        stockName: '卫星化学',
        status: 'completed',
        progress: 100,
        reportType: 'detailed',
        createdAt: '2026-08-17T13:53:00Z',
      }],
    });
    vi.mocked(historyApi.getList).mockResolvedValue({
      total: 1,
      page: 1,
      limit: 50,
      items: [{
        id: 7,
        queryId: 'query-7',
        stockCode: '002648',
        stockName: '卫星化学',
        reportType: 'detailed',
        analysisSummary: '趋势保持稳定，等待新的量能信号。',
        operationAdvice: '持有',
        action: 'hold',
        actionLabel: '持有',
        createdAt: '2026-08-17T13:53:00Z',
      }],
    });

    renderPage(<><MobileAnalysisPage /><LocationProbe /></>, '/analysis');

    expect(await screen.findByRole('heading', { name: '历史报告', level: 2 })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '分析进度' })).not.toBeInTheDocument();
    expect(screen.getByText('趋势保持稳定，等待新的量能信号。')).toHaveClass('line-clamp-1');
    expect(screen.getByText('持有')).toHaveClass('text-cyan');
    fireEvent.click(screen.getByRole('button', { name: /卫星化学002648/ }));
    expect(screen.getByTestId('location')).toHaveTextContent('/reports?id=7');
  });

  it('removes reports from the mobile bottom navigation', () => {
    renderPage(<MobileLiteShell><div /></MobileLiteShell>);

    const themeButton = screen.getByRole('button', { name: /切换主题|Toggle theme/ });
    fireEvent.click(themeButton);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    const navigation = screen.getByRole('navigation');
    expect(within(navigation).getAllByRole('link')).toHaveLength(4);
    expect(within(navigation).queryByRole('link', { name: '报告' })).not.toBeInTheDocument();
  });

  it('switches the report list to A-share market reviews', async () => {
    renderPage(<MobileReportsPage />, '/reports');

    fireEvent.click(screen.getByRole('tab', { name: '大盘复盘' }));

    await waitFor(() => expect(historyApi.getList).toHaveBeenLastCalledWith(expect.objectContaining({
      stockCode: 'MARKET',
      reportType: 'market_review',
    })));
  });

  it('returns from report detail to the watchlist', async () => {
    vi.mocked(historyApi.getDetail).mockReturnValue(new Promise(() => undefined));

    renderPage(<><MobileReportsPage /><LocationProbe /></>, '/reports?id=7');

    fireEvent.click(await screen.findByRole('button', { name: '返回自选' }));

    expect(screen.getByTestId('location')).toHaveTextContent('/');
    expect(screen.queryByRole('button', { name: '返回报告列表' })).not.toBeInTheDocument();
  });

});
