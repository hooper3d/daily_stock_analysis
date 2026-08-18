import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, FileText, LoaderCircle } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toApiErrorMessage } from '../../api/error';
import { historyApi } from '../../api/history';
import { InlineAlert } from '../../components/common';
import { ReportSummary } from '../../components/report/ReportSummary';
import type { AnalysisReport, HistoryItem } from '../../types/analysis';
import { getDecisionActionLabel, getLegacyDecisionAction } from '../../utils/decisionAction';

type ReportTab = 'stock' | 'market';

type MobileReportsPageProps = {
  embedded?: boolean;
  refreshKey?: number;
};

const formatTime = (value: string) => new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
}).format(new Date(value));

const getAdviceTone = (item: HistoryItem) => {
  const action = item.action || getLegacyDecisionAction(item.actionLabel || item.operationAdvice);
  if (action === 'buy' || action === 'add') return 'border-danger/25 bg-danger/10 text-danger';
  if (action === 'hold') return 'border-cyan/25 bg-cyan/10 text-cyan';
  if (action === 'watch' || action === 'alert') return 'border-warning/25 bg-warning/10 text-warning';
  if (action === 'reduce' || action === 'sell' || action === 'avoid') {
    return 'border-success/25 bg-success/10 text-success';
  }
  return 'border-border bg-elevated text-secondary-text';
};

const MobileReportsPage = ({ embedded = false, refreshKey = 0 }: MobileReportsPageProps) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialReportId = useRef(Number(searchParams.get('id')));
  const stockFilter = embedded ? undefined : searchParams.get('stock') || undefined;
  const initialTab: ReportTab = searchParams.get('type') === 'market' ? 'market' : 'stock';
  const [tab, setTab] = useState<ReportTab>(initialTab);
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [selected, setSelected] = useState<AnalysisReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async (nextTab: ReportTab) => {
    setLoading(true);
    setError(null);
    try {
      const result = await historyApi.getList({
        page: 1,
        limit: 50,
        stockCode: nextTab === 'market' ? 'MARKET' : stockFilter,
        reportType: nextTab === 'market' ? 'market_review' : undefined,
      });
      setItems(result.items.filter((item) => nextTab === 'market' ? item.reportType === 'market_review' : item.reportType !== 'market_review'));
    } catch (err: unknown) {
      setError(toApiErrorMessage(err, '无法读取历史报告。'));
    } finally {
      setLoading(false);
    }
  }, [stockFilter]);

  const openReport = useCallback(async (id: number) => {
    setLoadingDetail(true);
    setError(null);
    try {
      const report = await historyApi.getDetail(id);
      setSelected(report);
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.set('id', String(id));
        return next;
      }, { replace: true });
    } catch (err: unknown) {
      setError(toApiErrorMessage(err, '无法读取报告详情。'));
    } finally {
      setLoadingDetail(false);
    }
  }, [setSearchParams]);

  useEffect(() => {
    void loadList(tab);
  }, [loadList, refreshKey, tab]);

  useEffect(() => {
    const id = initialReportId.current;
    if (Number.isInteger(id) && id > 0) void openReport(id);
  }, [openReport]);

  const changeTab = (nextTab: ReportTab) => {
    setTab(nextTab);
    setSelected(null);
    if (!embedded) setSearchParams(nextTab === 'market' ? { type: 'market' } : {}, { replace: true });
  };

  if (selected || loadingDetail) {
    return (
      <div className="mobile-lite-report-detail py-2">
        <button type="button" onClick={() => navigate('/')} className="mb-4 inline-flex h-10 items-center gap-2 text-sm font-medium text-secondary-text hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          返回自选
        </button>
        {loadingDetail ? (
          <div className="flex items-center justify-center gap-2 py-20 text-sm text-secondary-text">
            <LoaderCircle className="h-4 w-4 animate-spin" />
            正在读取报告
          </div>
        ) : selected ? <ReportSummary data={selected} isHistory /> : null}
      </div>
    );
  }

  return (
    <div className={embedded ? 'space-y-4' : 'mobile-lite-page space-y-4 py-2'}>
      <div>
        {embedded ? (
          <h2 className="text-base font-semibold text-foreground">历史报告</h2>
        ) : (
          <h1 className="text-xl font-semibold text-foreground">历史报告</h1>
        )}
        <p className="mt-1 text-sm text-secondary-text">
          {embedded ? '保留最近的个股分析和大盘复盘。' : '个股分析和市场复盘统一在这里查看。'}
        </p>
      </div>

      <div className="grid grid-cols-2 border-b border-border" role="tablist" aria-label="报告类型">
        {([
          ['stock', '个股报告'],
          ['market', '大盘复盘'],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={`h-11 border-b-2 text-sm font-medium ${tab === value ? 'border-cyan text-cyan' : 'border-transparent text-secondary-text'}`}
            onClick={() => changeTab(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {error ? <InlineAlert variant="danger" title="读取失败" message={error} /> : null}
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-secondary-text">
          <LoaderCircle className="h-4 w-4 animate-spin" />
          正在读取报告
        </div>
      ) : items.length === 0 ? (
        <div className="py-16 text-center">
          <FileText className="mx-auto h-7 w-7 text-muted-text" />
          <p className="mt-3 text-sm font-medium text-foreground">暂无{tab === 'market' ? '大盘复盘' : '个股报告'}</p>
          <p className="mt-1 text-sm text-secondary-text">完成分析后会自动出现在这里。</p>
        </div>
      ) : (
        <div className="divide-y divide-border border-y border-border">
          {items.map((item) => {
            const adviceLabel = tab === 'stock'
              ? getDecisionActionLabel(item.action, item.actionLabel, item.operationAdvice, null)
              : null;
            return (
              <button
                key={item.id}
                type="button"
                className="flex min-h-20 w-full items-center gap-3 py-3 text-left"
                onClick={() => {
                  if (embedded) {
                    navigate(`/reports?id=${item.id}`);
                  } else {
                    void openReport(item.id);
                  }
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <strong className="truncate text-sm text-foreground">{item.stockName || (tab === 'market' ? 'A 股大盘复盘' : item.stockCode)}</strong>
                    {tab === 'stock' ? <span className="shrink-0 text-xs text-muted-text">{item.stockCode}</span> : null}
                    {adviceLabel ? (
                      <span className={`ml-auto max-w-20 shrink-0 truncate rounded border px-1.5 py-0.5 text-xs leading-none ${getAdviceTone(item)}`}>
                        {adviceLabel}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 line-clamp-1 text-sm text-secondary-text">{item.analysisSummary || item.operationAdvice || '查看完整报告'}</p>
                  <p className="mt-1 text-xs text-muted-text">{formatTime(item.createdAt)}</p>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-text" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default MobileReportsPage;
