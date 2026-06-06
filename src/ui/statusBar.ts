import * as vscode from 'vscode';
import type { DisplayUnit, QuotaSnapshot, UsageTotals } from '../types';
import { formatMoney, formatTokens } from '../format';

/** Status-bar item showing today's usage; click opens the dashboard. */
export class StatusBar {
  private readonly item: vscode.StatusBarItem;

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.item.command = 'copilotTracker.openDashboard';
  }

  update(
    today: UsageTotals,
    unit: DisplayUnit,
    currency: 'usd' | 'credits',
    quota: QuotaSnapshot | undefined,
    enabled: boolean
  ): void {
    if (!enabled) {
      this.item.hide();
      return;
    }

    const main =
      unit === 'tokens'
        ? `${formatTokens(today.totalTokens)} tok`
        : formatMoney(today.costUsd, currency);

    const quotaStr =
      quota && quota.limit > 0 ? ` · ${quota.used}/${quota.limit}` : '';

    this.item.text = `$(copilot) ${main}${quotaStr}`;
    this.item.tooltip = new vscode.MarkdownString(
      [
        `**Copilot usage — today**`,
        '',
        `- Requests: ${today.requests}`,
        `- Input: ${formatTokens(today.inputTokens)} · Output: ${formatTokens(today.outputTokens)}`,
        `- Cached (read): ${formatTokens(today.cacheReadTokens)}`,
        `- Cost: ${formatMoney(today.costUsd, currency)}`,
        quota && quota.limit > 0
          ? `- Quota: ${quota.used}/${quota.limit}${quota.resetDate ? ` (resets ${quota.resetDate})` : ''}`
          : '',
        '',
        `_Click to open dashboard._`
      ]
        .filter(Boolean)
        .join('\n')
    );
    this.item.show();
  }

  dispose(): void {
    this.item.dispose();
  }
}
