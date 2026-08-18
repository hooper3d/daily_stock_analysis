import React from 'react';
import type { AnalysisResult, AnalysisReport } from '../../types/analysis';
import { ReportOverview } from './ReportOverview';
import { ReportStrategy } from './ReportStrategy';
import { ReportNews } from './ReportNews';
import { ReportDetails } from './ReportDetails';
import { ReportDiagnostics } from './ReportDiagnostics';
import { AnalysisContextSummary } from './AnalysisContextSummary';
import { MarketReviewReportView } from './MarketReviewReportView';
import { getReportText, normalizeReportLanguage } from '../../utils/reportLanguage';
import { isMobileLiteMode } from '../../utils/runtimeProfile';

interface ReportSummaryProps {
  data: AnalysisResult | AnalysisReport;
  isHistory?: boolean;
  /** 自选相关 */
  watchlist?: {
    isInWatchlist: (code: string) => boolean;
    onToggle: (code: string) => void;
    isActioning: boolean;
    actionMessage: string | null;
  };
  onOpenRunFlow?: (recordId: number) => void;
}

/**
 * 完整报告展示组件
 * 按主体内容优先、透明度信息后置的顺序展示报告。
 */
export const ReportSummary: React.FC<ReportSummaryProps> = ({
  data,
  isHistory = false,
  watchlist,
  onOpenRunFlow,
}) => {
  // 兼容 AnalysisResult 和 AnalysisReport 两种数据格式
  const report: AnalysisReport = 'report' in data ? data.report : data;
  // 使用 report id，因为 queryId 在批量分析时可能重复，且历史报告详情接口需要 recordId 来获取关联资讯和详情数据
  const recordId = report.meta.id;
  const diagnosticSummary = 'diagnosticSummary' in data ? data.diagnosticSummary : undefined;

  const { meta, summary, strategy, details } = report;
  const reportLanguage = normalizeReportLanguage(meta.reportLanguage);
  const text = getReportText(reportLanguage);
  const modelUsed = (meta.modelUsed || '').trim();
  const shouldShowModel = Boolean(
    modelUsed && !['unknown', 'error', 'none', 'null', 'n/a'].includes(modelUsed.toLowerCase()),
  );

  if (meta.reportType === 'market_review') {
    return (
      <MarketReviewReportView
        report={report}
        recordId={recordId}
        reportLanguage={reportLanguage}
        onOpenRunFlow={onOpenRunFlow}
      />
    );
  }

  return (
    <div className="space-y-5 pb-8 animate-fade-in">
      {/* 概览区（首屏） */}
      <ReportOverview
        meta={meta}
        summary={summary}
        details={details}
        dataQuality={details?.analysisContextPackOverview?.dataQuality}
        isHistory={isHistory}
        watchlist={watchlist}
      />

      {/* 策略点位区 */}
      <ReportStrategy strategy={strategy} language={reportLanguage} />

      {/* 资讯区 */}
      <ReportNews recordId={recordId} limit={8} language={reportLanguage} />

      {isMobileLiteMode ? (
        <details className="mobile-report-technical border-y border-border py-1">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between py-2 text-sm font-medium text-secondary-text">
            <span>数据与运行详情</span>
            <span className="text-xs text-muted-text">点击展开</span>
          </summary>
          <div className="space-y-3 pb-3 pt-2">
            <AnalysisContextSummary
              overview={details?.analysisContextPackOverview}
              language={reportLanguage}
            />
            <ReportDiagnostics
              recordId={recordId}
              summary={diagnosticSummary}
              language={reportLanguage}
              onOpenRunFlow={onOpenRunFlow}
            />
            <ReportDetails details={details} recordId={recordId} language={reportLanguage} />
          </div>
        </details>
      ) : (
        <>
          {/* 输入数据块低敏摘要 */}
          <AnalysisContextSummary
            overview={details?.analysisContextPackOverview}
            language={reportLanguage}
          />

          {/* 运行诊断摘要 */}
          <ReportDiagnostics
            recordId={recordId}
            summary={diagnosticSummary}
            language={reportLanguage}
            onOpenRunFlow={onOpenRunFlow}
          />

          {/* 透明度与追溯区 */}
          <ReportDetails details={details} recordId={recordId} language={reportLanguage} />
        </>
      )}

      {/* 分析模型标记（Issue #528）— 报告末尾 */}
      {shouldShowModel && (
        <p className="px-1 text-xs text-muted-text">
          {text.analysisModel}: {modelUsed}
        </p>
      )}
    </div>
  );
};
