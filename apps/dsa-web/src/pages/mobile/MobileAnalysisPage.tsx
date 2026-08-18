import { useCallback, useEffect, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { analysisApi } from '../../api/analysis';
import { toApiErrorMessage } from '../../api/error';
import { AnalysisFunnel } from '../../components/analysis/AnalysisFunnel';
import { Button, InlineAlert } from '../../components/common';
import type { AnalysisReport, AnalysisRequest, TaskInfo, TaskStatus } from '../../types/analysis';
import type { RunFlowSnapshot } from '../../types/runFlow';
import { normalizeStockCode } from '../../utils/stockCode';
import MobileReportsPage from './MobileReportsPage';

const isActiveTask = (task: TaskInfo) => task.status === 'pending' || task.status === 'processing';
const isActiveTaskStatus = (task: TaskStatus) => task.status === 'pending' || task.status === 'processing';

const getModelDisplayName = (modelName?: string) => {
  if (!modelName) return null;
  if (modelName === 'codex_cli') return 'Codex CLI · 模型未记录';
  if (modelName.startsWith('deepseek/')) return modelName.replace('deepseek/', 'DeepSeek · ');
  return modelName;
};

const getTaskFailureMessage = (stockCode: string, error?: string) => {
  if (error?.includes('LLM returned empty response')) {
    return `${stockCode} 分析失败：AI 模型未返回有效内容，请稍后重新分析。`;
  }
  return `${stockCode} 分析失败：${error || '未生成报告，请稍后重新分析。'}`;
};

type SubmitStockOptions = {
  stockCode?: string;
  stockName?: string;
  selectionSource?: AnalysisRequest['selectionSource'];
  skills?: string[];
};

const MobileAnalysisPage = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [code, setCode] = useState(() => searchParams.get('code') || '');
  const [tasks, setTasks] = useState<TaskInfo[]>([]);
  const [taskFlows, setTaskFlows] = useState<Record<string, RunFlowSnapshot>>({});
  const [completedReport, setCompletedReport] = useState<AnalysisReport | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [noticeTitle, setNoticeTitle] = useState('已提交');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trackedTask, setTrackedTask] = useState<{ taskId: string; stockCode: string } | null>(null);
  const [reportsRefreshKey, setReportsRefreshKey] = useState(0);
  const hadActiveTasksRef = useRef(false);
  const autoSubmittedRef = useRef(false);
  const activeTasks = tasks.filter(isActiveTask);
  const activeTaskIds = activeTasks.map((task) => task.taskId).sort().join('|');

  const loadTasks = useCallback(async (showError = true) => {
    try {
      const result = await analysisApi.getTasks({ limit: 12 });
      const hasActiveTasks = result.tasks.some(isActiveTask);
      if (hadActiveTasksRef.current && !hasActiveTasks) {
        setReportsRefreshKey((current) => current + 1);
      }
      hadActiveTasksRef.current = hasActiveTasks;
      setTasks(result.tasks);
      return true;
    } catch (err: unknown) {
      if (showError) setError(toApiErrorMessage(err, '无法读取任务进度。'));
      return false;
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  useEffect(() => {
    if (!tasks.some(isActiveTask)) return undefined;
    const timer = window.setInterval(() => void loadTasks(), 2500);
    return () => window.clearInterval(timer);
  }, [loadTasks, tasks]);

  useEffect(() => {
    const taskIds = activeTaskIds ? activeTaskIds.split('|').filter(Boolean) : [];
    if (taskIds.length === 0) return undefined;

    let cancelled = false;
    const loadFlows = async () => {
      const snapshots = await Promise.all(taskIds.map(async (taskId) => {
        try {
          return await analysisApi.getTaskFlow(taskId);
        } catch {
          return null;
        }
      }));
      if (cancelled) return;
      setTaskFlows((current) => {
        const next = { ...current };
        snapshots.forEach((snapshot) => {
          if (snapshot) next[snapshot.taskId] = snapshot;
        });
        return next;
      });
    };

    void loadFlows();
    const timer = window.setInterval(() => void loadFlows(), 2_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeTaskIds]);

  useEffect(() => {
    if (!trackedTask) return undefined;

    let cancelled = false;
    const checkStatus = async () => {
      try {
        const status = await analysisApi.getStatus(trackedTask.taskId);
        if (cancelled) return;
        setError(null);
        if (isActiveTaskStatus(status)) return;

        setTrackedTask(null);
        setNotice(null);
        await loadTasks(false);
        if (status.status === 'completed') {
          if (status.result?.report) setCompletedReport(status.result.report);
          setNoticeTitle('分析完成');
          setNotice(`${trackedTask.stockCode} 分析完成，新报告已生成。`);
          setReportsRefreshKey((current) => current + 1);
          return;
        }
        if (status.status === 'failed') {
          setError(getTaskFailureMessage(trackedTask.stockCode, status.error));
          return;
        }
        if (status.status === 'interrupted') {
          setError(`${trackedTask.stockCode} 分析因服务重启中断，请重新提交。`);
          return;
        }
        setError(`${trackedTask.stockCode} 分析已${status.status === 'cancelled' ? '取消' : '停止'}，未生成报告。`);
      } catch (err: unknown) {
        if (!cancelled) setError(toApiErrorMessage(err, '无法读取本次分析状态。'));
      }
    };

    void checkStatus();
    const timer = window.setInterval(() => void checkStatus(), 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [loadTasks, trackedTask]);

  const submitStock = useCallback(async (options: SubmitStockOptions = {}) => {
    const normalized = normalizeStockCode(options.stockCode ?? code);
    if (!/^\d{6}$/.test(normalized)) {
      setError('请输入 6 位 A 股代码。');
      return;
    }
    setSubmitting(true);
    setError(null);
    setNoticeTitle('已提交');
    setNotice(null);
    setCompletedReport(null);
    try {
      const response = await analysisApi.analyzeAsync({
        stockCode: normalized,
        reportType: 'detailed',
        asyncMode: true,
        analysisPhase: 'auto',
        reportLanguage: 'zh',
        stockName: options.stockName,
        selectionSource: options.selectionSource ?? 'manual',
        skills: options.skills,
        notify: false,
      });
      setCode(normalized);
      if ('taskId' in response) {
        setTrackedTask({ taskId: response.taskId, stockCode: normalized });
      }
      setNotice(`${normalized} 已提交，完成后会显示在下方报告中。`);
      await loadTasks(false);
    } catch (err: unknown) {
      setError(toApiErrorMessage(err, '提交分析失败。'));
    } finally {
      setSubmitting(false);
    }
  }, [code, loadTasks]);

  useEffect(() => {
    if (searchParams.get('auto') !== '1' || autoSubmittedRef.current) {
      return;
    }
    autoSubmittedRef.current = true;
    const selectionSource = searchParams.get('source');
    const nextSearchParams = new URLSearchParams(searchParams);
    nextSearchParams.delete('auto');
    setSearchParams(nextSearchParams, { replace: true });
    void submitStock({
      stockCode: searchParams.get('code') || '',
      stockName: searchParams.get('name') || undefined,
      selectionSource: selectionSource === 'screening_hotspot' || selectionSource === 'screening_result'
        ? selectionSource
        : 'manual',
      skills: searchParams.getAll('skill').filter(Boolean),
    });
  }, [searchParams, setSearchParams, submitStock]);

  const submitReview = async () => {
    setReviewing(true);
    setError(null);
    setNoticeTitle('已提交');
    setNotice(null);
    try {
      await analysisApi.triggerMarketReview({ sendNotification: false, regions: ['cn'], reportLanguage: 'zh' });
      setNotice('大盘复盘已提交，完成后会显示在下方报告中。');
      await loadTasks(false);
    } catch (err: unknown) {
      setError(toApiErrorMessage(err, '提交大盘复盘失败。'));
    } finally {
      setReviewing(false);
    }
  };

  const activeStockTasks = activeTasks.filter((task) => task.stockCode !== 'MARKET');
  const activeMarketTasks = activeTasks.filter((task) => task.stockCode === 'MARKET');
  const latestFailedTask = tasks.find((task) => task.status === 'failed' || task.status === 'interrupted');

  return (
    <div className="mobile-lite-page space-y-5 py-2">
      <section className="border-b border-border pb-5">
        <h1 className="text-xl font-semibold text-foreground">手动分析</h1>
        <p className="mt-1 text-sm text-secondary-text">每次分析一只 A 股，任务在后台继续运行。</p>
        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <input
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void submitStock();
            }}
            inputMode="numeric"
            maxLength={6}
            placeholder="输入 6 位股票代码"
            aria-label="股票代码"
            className="h-11 min-w-0 rounded-xl border border-border bg-surface px-3 text-base text-foreground outline-none focus:border-cyan"
          />
          <Button className="h-11 px-4" isLoading={submitting} loadingText="提交中" onClick={() => void submitStock()}>
            分析
          </Button>
        </div>
      </section>

      <section className="flex items-center justify-between gap-3 border-b border-border pb-5">
        <div>
          <h2 className="text-sm font-semibold text-foreground">A 股大盘复盘</h2>
          <p className="mt-1 text-xs text-secondary-text">生成当前市场总结，不发送通知。</p>
        </div>
        <Button variant="secondary" className="shrink-0" isLoading={reviewing} onClick={() => void submitReview()}>
          复盘
        </Button>
      </section>

      {notice ? <InlineAlert variant="success" title={noticeTitle} message={notice} /> : null}
      {error ? <InlineAlert variant="danger" title="操作失败" message={error} /> : null}

      {activeStockTasks.length > 0 ? (
        <div className="space-y-4">
          {activeStockTasks.map((task) => (
            <AnalysisFunnel key={task.taskId} task={task} flow={taskFlows[task.taskId]} />
          ))}
        </div>
      ) : null}

      {activeMarketTasks.length > 0 ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-foreground">正在生成大盘复盘</h2>
          <div className="divide-y divide-border border-y border-border">
            {activeMarketTasks.map((task) => (
              <article key={task.taskId} className="flex items-start gap-3 py-3">
                <LoaderCircle className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-cyan" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="truncate text-sm text-foreground">{task.stockName || (task.stockCode === 'MARKET' ? 'A 股大盘复盘' : task.stockCode)}</strong>
                    <span className="text-xs tabular-nums text-secondary-text">{task.progress || 0}%</span>
                  </div>
                  {getModelDisplayName(task.modelName) ? (
                    <p className="mt-1 truncate text-xs text-secondary-text">模型 · {getModelDisplayName(task.modelName)}</p>
                  ) : null}
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-hover">
                    <div className="h-full bg-cyan transition-[width]" style={{ width: `${Math.max(2, task.progress || 0)}%` }} />
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {completedReport ? (
        <AnalysisFunnel
          report={completedReport}
          onOpenReport={(recordId) => navigate(`/reports?id=${recordId}`)}
        />
      ) : null}

      {latestFailedTask ? (
        <InlineAlert
          variant="danger"
          title={latestFailedTask.status === 'interrupted' ? '分析已中断' : '最近一次分析失败'}
          message={latestFailedTask.status === 'interrupted'
            ? `${latestFailedTask.stockName || latestFailedTask.stockCode} 因服务重启中断，请重新提交分析。`
            : getTaskFailureMessage(latestFailedTask.stockName || latestFailedTask.stockCode, latestFailedTask.error)}
        />
      ) : null}

      <MobileReportsPage embedded refreshKey={reportsRefreshKey} />
    </div>
  );
};

export default MobileAnalysisPage;
