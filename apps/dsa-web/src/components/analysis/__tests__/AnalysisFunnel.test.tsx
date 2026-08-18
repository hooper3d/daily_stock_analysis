import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskInfo } from '../../../types/analysis';
import { AnalysisFunnel } from '../AnalysisFunnel';

const activeTask: TaskInfo = {
  taskId: 'task-live',
  stockCode: '300037',
  stockName: '新宙邦',
  status: 'processing',
  progress: 64,
  message: '正在调用 AI 模型',
  reportType: 'detailed',
  modelName: 'gpt-5.6-terra',
  createdAt: '2026-08-18T10:00:00Z',
  startedAt: '2026-08-18T10:00:00Z',
};

describe('AnalysisFunnel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-18T10:00:10Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps long AI reasoning visibly alive and clears the warning when the stage advances', async () => {
    const view = render(<AnalysisFunnel task={activeTask} />);

    expect(screen.getAllByText('正在调用 AI 模型')).not.toHaveLength(0);
    expect(screen.getByText(/真实进度 · 已运行/)).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(36_000);
    });
    expect(screen.getByText(/模型仍在计算/)).toBeInTheDocument();

    await act(async () => {
      view.rerender(
        <AnalysisFunnel
          task={{ ...activeTask, progress: 76, message: '正在生成多空研判' }}
        />,
      );
    });

    expect(screen.getAllByText('正在生成多空研判')).not.toHaveLength(0);
    expect(screen.getByText(/真实进度 · 已运行/)).toBeInTheDocument();
    expect(screen.queryByText(/模型仍在计算/)).not.toBeInTheDocument();
  });
});
