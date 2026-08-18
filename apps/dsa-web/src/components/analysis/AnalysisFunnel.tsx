import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Brain,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  FileText,
  Landmark,
  Layers3,
  LoaderCircle,
  Newspaper,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import type { AnalysisReport, AnalysisContextPackBlockStatus, TaskInfo } from '../../types/analysis';
import type { RunFlowNode, RunFlowSnapshot, RunFlowStatus } from '../../types/runFlow';

type DimensionKey = 'technical' | 'volume' | 'chip' | 'fundamental' | 'news' | 'market';

type DimensionDefinition = {
  key: DimensionKey;
  label: string;
  icon: typeof Activity;
  blockKeys: string[];
  dataTypes: string[];
  readyAt: number;
};

type DimensionView = DimensionDefinition & {
  status: RunFlowStatus;
  statusLabel: string;
  summary: string;
  detail: string;
  source?: string | null;
  score?: number | null;
};

type AnalysisFunnelProps = {
  task?: TaskInfo | null;
  flow?: RunFlowSnapshot | null;
  report?: AnalysisReport | null;
  onOpenReport?: (recordId: number) => void;
};

const DIMENSIONS: DimensionDefinition[] = [
  {
    key: 'technical',
    label: '技术趋势',
    icon: Activity,
    blockKeys: ['technical', 'daily_bars'],
    dataTypes: ['technical', 'daily_data', 'daily_bars'],
    readyAt: 32,
  },
  {
    key: 'volume',
    label: '量价结构',
    icon: BarChart3,
    blockKeys: ['quote', 'daily_bars'],
    dataTypes: ['realtime_quote', 'daily_data', 'daily_bars'],
    readyAt: 32,
  },
  {
    key: 'chip',
    label: '筹码分布',
    icon: Layers3,
    blockKeys: ['chip'],
    dataTypes: ['chip'],
    readyAt: 32,
  },
  {
    key: 'fundamental',
    label: '基本面',
    icon: Landmark,
    blockKeys: ['fundamentals'],
    dataTypes: ['fundamental', 'fundamentals'],
    readyAt: 46,
  },
  {
    key: 'news',
    label: '新闻舆情',
    icon: Newspaper,
    blockKeys: ['news', 'announcements'],
    dataTypes: ['news', 'news_search', 'announcements'],
    readyAt: 58,
  },
  {
    key: 'market',
    label: '板块环境',
    icon: CircleDot,
    blockKeys: [],
    dataTypes: ['belong_boards'],
    readyAt: 64,
  },
];

const BLOCK_STATUS_TO_FLOW: Record<AnalysisContextPackBlockStatus, RunFlowStatus> = {
  available: 'success',
  fallback: 'fallback',
  partial: 'degraded',
  stale: 'degraded',
  estimated: 'degraded',
  missing: 'skipped',
  not_supported: 'skipped',
  fetch_failed: 'failed',
};

const STATUS_LABEL: Record<RunFlowStatus, string> = {
  pending: '等待',
  running: '处理中',
  success: '已完成',
  failed: '异常',
  degraded: '部分可用',
  fallback: '已降级',
  timeout: '超时',
  cancel_requested: '取消中',
  cancelled: '已取消',
  skipped: '暂无数据',
  unknown: '等待',
};

const STATUS_TONE: Record<RunFlowStatus, string> = {
  pending: 'border-border bg-elevated text-muted-text',
  running: 'border-cyan/30 bg-cyan/10 text-cyan',
  success: 'border-success/25 bg-success/10 text-success',
  failed: 'border-danger/25 bg-danger/10 text-danger',
  degraded: 'border-warning/25 bg-warning/10 text-warning',
  fallback: 'border-warning/25 bg-warning/10 text-warning',
  timeout: 'border-danger/25 bg-danger/10 text-danger',
  cancel_requested: 'border-warning/25 bg-warning/10 text-warning',
  cancelled: 'border-border bg-elevated text-muted-text',
  skipped: 'border-border bg-elevated text-muted-text',
  unknown: 'border-border bg-elevated text-muted-text',
};

const asRecord = (value: unknown): Record<string, unknown> => (
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
);

const cleanText = (value: unknown): string | null => {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
};

const textAt = (value: unknown, ...path: string[]): string | null => {
  let current = value;
  for (const key of path) current = asRecord(current)[key];
  return cleanText(current);
};

const arrayAt = (value: unknown, ...path: string[]): string[] => {
  let current = value;
  for (const key of path) current = asRecord(current)[key];
  if (!Array.isArray(current)) return [];
  return current.map(cleanText).filter((item): item is string => Boolean(item));
};

const numberAt = (value: unknown, ...path: string[]): number | null => {
  let current = value;
  for (const key of path) current = asRecord(current)[key];
  if (typeof current === 'number' && Number.isFinite(current)) return current;
  const parsed = Number(current);
  return Number.isFinite(parsed) ? parsed : null;
};

const firstText = (...values: Array<string | null | undefined>): string => (
  values.find((value) => typeof value === 'string' && value.trim())?.trim() || ''
);

const compact = (value: string, limit = 58): string => (
  value.length > limit ? `${value.slice(0, limit).trim()}…` : value
);

const formatDuration = (seconds: number): string => {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  if (safeSeconds < 60) return `${safeSeconds}秒`;
  const minutes = Math.floor(safeSeconds / 60);
  const remaining = safeSeconds % 60;
  return remaining ? `${minutes}分${remaining}秒` : `${minutes}分钟`;
};

const nodeDataType = (node: RunFlowNode): string => {
  const metadata = node.metadata || {};
  return String(metadata.dataType || metadata.data_type || '').toLowerCase();
};

const chooseStatus = (statuses: RunFlowStatus[]): RunFlowStatus | null => {
  if (statuses.length === 0) return null;
  const unique = new Set(statuses);
  if (unique.has('running')) return 'running';
  if (unique.has('fallback')) return 'fallback';
  if (unique.has('degraded')) return 'degraded';
  if (unique.has('success')) {
    return unique.has('failed') || unique.has('timeout') ? 'degraded' : 'success';
  }
  if (unique.has('failed')) return 'failed';
  if (unique.has('timeout')) return 'timeout';
  if (unique.has('cancel_requested')) return 'cancel_requested';
  if (unique.has('cancelled')) return 'cancelled';
  if (unique.has('skipped')) return 'skipped';
  if (unique.has('pending')) return 'pending';
  return 'unknown';
};

const reportDimensionSummary = (key: DimensionKey, report: AnalysisReport): string => {
  const raw = report.details?.rawResult || {};
  const dashboard = asRecord(asRecord(raw).dashboard);
  const dataPerspective = asRecord(dashboard.dataPerspective);
  const intelligence = asRecord(dashboard.intelligence);
  const signalAttribution = asRecord(dashboard.signalAttribution);

  if (key === 'technical') {
    return firstText(
      textAt(raw, 'technicalAnalysis'),
      textAt(raw, 'trendAnalysis'),
      textAt(dataPerspective, 'trendStatus', 'maAlignment'),
      report.summary.trendPrediction,
    );
  }
  if (key === 'volume') {
    return firstText(
      textAt(raw, 'volumeAnalysis'),
      textAt(dataPerspective, 'volumeAnalysis', 'volumeMeaning'),
      textAt(raw, 'maAnalysis'),
    );
  }
  if (key === 'chip') {
    const chip = asRecord(dataPerspective.chipStructure);
    const health = cleanText(chip.chipHealth);
    const profit = numberAt(chip, 'profitRatio');
    const concentration = numberAt(chip, 'concentration');
    const parts = [
      health ? `筹码${health}` : null,
      profit !== null ? `获利盘${profit}%` : null,
      concentration !== null ? `集中度${concentration}` : null,
    ].filter(Boolean);
    return firstText(parts.join(' · '), textAt(raw, 'patternAnalysis'));
  }
  if (key === 'fundamental') {
    return firstText(
      textAt(raw, 'fundamentalAnalysis'),
      textAt(raw, 'companyHighlights'),
      textAt(intelligence, 'earningsOutlook'),
    );
  }
  if (key === 'news') {
    return firstText(
      textAt(raw, 'newsSummary'),
      textAt(intelligence, 'latestNews'),
      textAt(intelligence, 'sentimentSummary'),
      textAt(raw, 'marketSentiment'),
    );
  }
  return firstText(
    textAt(raw, 'sectorPosition'),
    textAt(raw, 'hotTopics'),
    textAt(signalAttribution, 'strongestBullishSignal'),
  );
};

const dimensionScore = (key: DimensionKey, report: AnalysisReport): number | null => {
  const raw = report.details?.rawResult || {};
  const attribution = asRecord(asRecord(asRecord(raw).dashboard).signalAttribution);
  if (key === 'technical' || key === 'volume' || key === 'chip') {
    return numberAt(attribution, 'technicalIndicators');
  }
  if (key === 'fundamental') return numberAt(attribution, 'fundamentals');
  if (key === 'news') return numberAt(attribution, 'newsSentiment');
  return numberAt(attribution, 'marketConditions');
};

const blockStatus = (
  definition: DimensionDefinition,
  report: AnalysisReport,
): { status: RunFlowStatus; source?: string | null } => {
  const blocks = report.details?.analysisContextPackOverview?.blocks || [];
  const matched = blocks.filter((block) => definition.blockKeys.includes(block.key));
  if (matched.length === 0) return { status: 'success' };
  const statuses = matched.map((block) => BLOCK_STATUS_TO_FLOW[block.status]);
  return {
    status: chooseStatus(statuses) || 'success',
    source: matched.map((block) => block.source).filter(Boolean).join(' · ') || null,
  };
};

const activeDimension = (
  definition: DimensionDefinition,
  task: TaskInfo,
  flow?: RunFlowSnapshot | null,
): DimensionView => {
  const progress = task.progress || 0;
  const matchedNodes = (flow?.nodes || []).filter((node) => definition.dataTypes.includes(nodeDataType(node)));
  const nodeStatus = chooseStatus(matchedNodes.map((node) => node.status));
  let status = nodeStatus || 'pending';
  const message = task.message || '';

  if (!nodeStatus) {
    const isCurrent = progress < definition.readyAt && (
      (definition.key === 'technical' && progress >= 12)
      || (definition.key === 'volume' && progress >= 12)
      || (definition.key === 'chip' && progress >= 12)
      || (definition.key === 'fundamental' && progress >= 32)
      || (definition.key === 'news' && progress >= 46)
      || (definition.key === 'market' && progress >= 58)
    );
    status = progress >= definition.readyAt ? 'success' : (isCurrent ? 'running' : 'pending');
  }

  const nodeMessage = matchedNodes.map((node) => cleanText(node.message)).find(Boolean) || '';
  const summary = status === 'running'
    ? firstText(nodeMessage, message, '正在处理该维度')
    : status === 'success' || status === 'fallback' || status === 'degraded'
      ? firstText(nodeMessage, '输入已就绪，等待综合研判')
      : status === 'failed' || status === 'timeout'
        ? firstText(nodeMessage, '数据获取异常')
        : '等待前序数据';

  return {
    ...definition,
    status,
    statusLabel: status === 'success' && !nodeStatus ? '已就绪' : STATUS_LABEL[status],
    summary,
    detail: firstText(nodeMessage, message, summary),
    source: matchedNodes.map((node) => node.provider).filter(Boolean).join(' · ') || null,
  };
};

const completedDimension = (definition: DimensionDefinition, report: AnalysisReport): DimensionView => {
  const summary = reportDimensionSummary(definition.key, report);
  const availability = blockStatus(definition, report);
  return {
    ...definition,
    status: availability.status,
    statusLabel: STATUS_LABEL[availability.status],
    summary: summary || (availability.status === 'skipped' ? '本次没有可用输入' : '本次分析未单独输出该维度摘要'),
    detail: summary || '完整证据可在报告的数据追溯中查看。',
    source: availability.source,
    score: dimensionScore(definition.key, report),
  };
};

const statusIcon = (status: RunFlowStatus) => {
  if (status === 'running') return <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />;
  if (status === 'success') return <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />;
  if (status === 'failed' || status === 'timeout') return <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />;
  return <CircleDot className="h-3.5 w-3.5" aria-hidden="true" />;
};

const actionTone = (action?: string | null): string => {
  if (action === 'buy' || action === 'add') return 'text-danger';
  if (action === 'reduce' || action === 'sell' || action === 'avoid') return 'text-success';
  if (action === 'watch' || action === 'alert') return 'text-warning';
  return 'text-cyan';
};

const AnalysisActivity = ({
  complete,
  currentMessage,
  startedAt,
}: {
  complete: boolean;
  currentMessage: string;
  startedAt?: string;
}) => {
  const [now, setNow] = useState(() => Date.now());
  const [stageStartedAt] = useState(() => Date.now());

  useEffect(() => {
    if (complete) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [complete]);

  const parsedStartedAt = startedAt ? Date.parse(startedAt) : Number.NaN;
  const elapsedSeconds = Number.isFinite(parsedStartedAt) ? (now - parsedStartedAt) / 1_000 : 0;
  const idleSeconds = (now - stageStartedAt) / 1_000;
  const waitingMessage = complete
    ? '真实结果 · 已保存'
    : idleSeconds >= 120
      ? `已 ${Math.floor(idleSeconds)} 秒没有新的阶段结果，任务仍在后台运行`
      : idleSeconds >= 35
        ? `模型仍在计算，最近 ${Math.floor(idleSeconds)} 秒没有阶段变化`
        : `真实进度 · 已运行 ${formatDuration(elapsedSeconds)}`;

  return (
    <div className="mt-2 grid gap-1 text-xs sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-3">
      <span className="min-w-0 text-secondary-text">{currentMessage}</span>
      <span className={idleSeconds >= 120 && !complete ? 'text-warning sm:text-right' : 'text-muted-text sm:text-right'}>
        {waitingMessage}
      </span>
    </div>
  );
};

export const AnalysisFunnel = ({ task, flow, report, onOpenReport }: AnalysisFunnelProps) => {
  const [selectedDimension, setSelectedDimension] = useState<DimensionKey | null>(null);
  const isComplete = Boolean(report);
  const progress = isComplete ? 100 : Math.max(0, Math.min(99, task?.progress || 0));

  const signature = useMemo(() => JSON.stringify({
    progress,
    message: task?.message,
    nodes: flow?.nodes.map((node) => [node.id, node.status, node.message, node.recordCount]),
    events: flow?.events.map((event) => event.id),
    reportId: report?.meta.id,
  }), [flow?.events, flow?.nodes, progress, report?.meta.id, task?.message]);
  const dimensions = useMemo(() => DIMENSIONS.map((definition) => (
    report ? completedDimension(definition, report) : activeDimension(definition, task!, flow)
  )), [flow, report, task]);

  const activeDetail = dimensions.find((dimension) => dimension.key === selectedDimension) || null;
  const raw = report?.details?.rawResult || {};
  const dashboard = asRecord(asRecord(raw).dashboard);
  const intelligence = asRecord(dashboard.intelligence);
  const attribution = asRecord(dashboard.signalAttribution);
  const bullishSignals = arrayAt(intelligence, 'positiveCatalysts');
  const bearishSignals = arrayAt(intelligence, 'riskAlerts');
  const bullish = firstText(
    textAt(attribution, 'strongestBullishSignal'),
    bullishSignals[0],
    textAt(raw, 'buyReason'),
  );
  const bearish = firstText(
    textAt(attribution, 'strongestBearishSignal'),
    bearishSignals[0],
    textAt(raw, 'riskWarning'),
  );
  const qualityScore = report?.details?.analysisContextPackOverview?.dataQuality?.overallScore;
  const confidence = textAt(raw, 'confidenceLevel');
  const startedAt = task?.startedAt || task?.createdAt;
  const stockName = report?.meta.stockName || task?.stockName || task?.stockCode || '个股分析';
  const stockCode = report?.meta.stockCode || task?.stockCode || '';
  const modelName = report?.meta.modelUsed || task?.modelName;
  const currentMessage = report
    ? '分析完成，已形成建议报告'
    : task?.message || (task?.status === 'pending' ? '任务已进入队列' : '分析流程正在运行');
  const judgementRunning = !report && progress >= 64 && progress < 94;
  const validationRunning = !report && progress >= 94;
  const completedDimensions = dimensions.filter((dimension) => (
    ['success', 'fallback', 'degraded'].includes(dimension.status)
  )).length;

  return (
    <section className="analysis-funnel border-y border-border py-4" aria-label={`${stockName}分析沙漏`}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex min-w-0 items-baseline gap-2">
            <h2 className="truncate text-base font-semibold text-foreground">{stockName}</h2>
            {stockCode ? <span className="shrink-0 text-xs text-muted-text">{stockCode}</span> : null}
          </div>
          <p className="mt-1 truncate text-xs text-secondary-text">
            {modelName ? `模型 · ${modelName}` : '模型准备中'}
          </p>
        </div>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-cyan">{progress}%</span>
      </header>

      <div className="mt-3 h-1 overflow-hidden rounded-full bg-hover" aria-label={`分析进度 ${progress}%`}>
        <div className="h-full bg-cyan transition-[width] duration-500" style={{ width: `${Math.max(2, progress)}%` }} />
      </div>
      <AnalysisActivity
        key={signature}
        complete={isComplete}
        currentMessage={currentMessage}
        startedAt={startedAt}
      />

      <div className="mt-5 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-muted-text">第一层</p>
          <h3 className="text-sm font-semibold text-foreground">多维分析</h3>
        </div>
        <span className="text-xs tabular-nums text-secondary-text">{completedDimensions}/{dimensions.length} 已就绪</span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {dimensions.map((dimension) => {
          const Icon = dimension.icon;
          const selected = selectedDimension === dimension.key;
          return (
            <button
              key={dimension.key}
              type="button"
              aria-expanded={selected}
              aria-controls="analysis-dimension-detail"
              onClick={() => setSelectedDimension(selected ? null : dimension.key)}
              className={`min-h-24 rounded-lg border p-3 text-left transition-colors ${selected ? 'border-cyan/45 bg-cyan/5' : 'border-border bg-surface hover:border-cyan/25'}`}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0 text-cyan" aria-hidden="true" />
                  <span className="truncate text-sm font-medium text-foreground">{dimension.label}</span>
                </span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-muted-text transition-transform ${selected ? 'rotate-180' : ''}`} aria-hidden="true" />
              </span>
              <span className="mt-2 flex items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] leading-none ${STATUS_TONE[dimension.status]}`}>
                  {statusIcon(dimension.status)}
                  {dimension.statusLabel}
                </span>
                {dimension.score !== null && dimension.score !== undefined ? (
                  <span className="text-[11px] tabular-nums text-muted-text">贡献 {Math.round(dimension.score)}</span>
                ) : null}
              </span>
              <span className="mt-2 line-clamp-2 text-xs leading-5 text-secondary-text">{compact(dimension.summary)}</span>
            </button>
          );
        })}
      </div>

      {activeDetail ? (
        <div id="analysis-dimension-detail" className="mt-2 border-y border-border px-1 py-3">
          <div className="flex items-center justify-between gap-3">
            <strong className="text-sm text-foreground">{activeDetail.label}结果</strong>
            <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] ${STATUS_TONE[activeDetail.status]}`}>
              {statusIcon(activeDetail.status)}
              {activeDetail.statusLabel}
            </span>
          </div>
          <p className="mt-2 text-sm leading-6 text-secondary-text">{activeDetail.detail}</p>
          {activeDetail.source ? <p className="mt-2 text-xs text-muted-text">来源 · {activeDetail.source}</p> : null}
        </div>
      ) : null}

      <div className="mx-auto h-5 w-px bg-border" aria-hidden="true" />
      <div className={`mx-auto w-[88%] border-y px-3 py-3 ${judgementRunning ? 'border-cyan/40 bg-cyan/5' : 'border-border'}`}>
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
            {judgementRunning ? <LoaderCircle className="h-4 w-4 animate-spin text-cyan" /> : <Brain className="h-4 w-4 text-cyan" />}
            多空研判
          </span>
          <span className="text-[11px] text-muted-text">
            {report ? `多头 ${bullishSignals.length || 1} · 风险 ${bearishSignals.length || 1}` : (judgementRunning ? '正在生成' : '等待汇聚')}
          </span>
        </div>
        <div className="mt-3 grid grid-cols-2 divide-x divide-border">
          <div className="pr-3">
            <span className="text-xs font-medium text-danger">多头依据</span>
            <p className="mt-1 line-clamp-3 text-xs leading-5 text-secondary-text">
              {report ? bullish || '本次未单独给出看多依据' : (judgementRunning ? currentMessage : '等待多维输入完成')}
            </p>
          </div>
          <div className="pl-3">
            <span className="text-xs font-medium text-success">空头与风险</span>
            <p className="mt-1 line-clamp-3 text-xs leading-5 text-secondary-text">
              {report ? bearish || '本次未单独给出看空依据' : (judgementRunning ? '同步检查反证和风险条件' : '等待多维输入完成')}
            </p>
          </div>
        </div>
      </div>

      <div className="mx-auto h-5 w-px bg-border" aria-hidden="true" />
      <div className={`mx-auto w-[70%] rounded-lg border px-3 py-3 text-center ${validationRunning ? 'border-cyan/40 bg-cyan/5' : 'border-border bg-surface'}`}>
        <span className="flex items-center justify-center gap-2 text-xs font-medium text-muted-text">
          {validationRunning ? <LoaderCircle className="h-3.5 w-3.5 animate-spin text-cyan" /> : <ShieldCheck className="h-3.5 w-3.5 text-cyan" />}
          综合研判
        </span>
        <strong className="mt-1 block text-sm text-foreground">
          {report ? `${report.summary.trendPrediction || '研判完成'} · ${report.summary.sentimentScore}分` : (validationRunning ? '正在校验事实与风险' : '等待多空研判')}
        </strong>
      </div>

      <div className="mx-auto h-5 w-px bg-border" aria-hidden="true" />
      <div className="border-y border-border px-1 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan/10 text-cyan">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-text">最终输出</p>
              <h3 className="text-sm font-semibold text-foreground">建议报告</h3>
            </div>
          </div>
          {qualityScore !== null && qualityScore !== undefined ? (
            <span className="shrink-0 rounded border border-success/25 bg-success/10 px-2 py-1 text-xs text-success">
              数据质量 {Math.round(qualityScore)}
            </span>
          ) : null}
        </div>

        {report ? (
          <div className="mt-3">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <strong className={`text-lg ${actionTone(report.summary.action)}`}>{report.summary.operationAdvice}</strong>
              {confidence ? <span className="text-xs text-secondary-text">置信度 · {confidence}</span> : null}
            </div>
            <p className="mt-2 text-sm leading-6 text-secondary-text">{report.summary.analysisSummary}</p>
            {report.meta.id && onOpenReport ? (
              <button
                type="button"
                className="mt-3 inline-flex h-10 items-center gap-2 rounded-lg border border-cyan/30 px-3 text-sm font-medium text-cyan hover:bg-cyan/10"
                onClick={() => onOpenReport(report.meta.id!)}
              >
                查看完整报告
              </button>
            ) : null}
          </div>
        ) : (
          <div className="mt-3 flex items-center gap-2 text-sm text-secondary-text">
            {validationRunning ? <LoaderCircle className="h-4 w-4 animate-spin text-cyan" /> : <FileText className="h-4 w-4 text-muted-text" />}
            {validationRunning ? '正在形成最终建议报告' : '完成研判后在这里生成建议报告'}
          </div>
        )}
      </div>
    </section>
  );
};
