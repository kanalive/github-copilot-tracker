import * as vscode from 'vscode';
import type { DisplayUnit, ModelRate } from './types';

const SECTION = 'copilotTracker';

function cfg(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration(SECTION);
}

export const Config = {
  receiverPort(): number {
    return cfg().get<number>('receiverPort', 4318);
  },
  quotaRefreshSeconds(): number {
    return Math.max(30, cfg().get<number>('quotaRefreshSeconds', 300));
  },
  defaultUnit(): DisplayUnit {
    return cfg().get<DisplayUnit>('defaultUnit', 'amount');
  },
  currency(): 'usd' | 'credits' {
    return cfg().get<'usd' | 'credits'>('currency', 'usd');
  },
  modelRateOverrides(): Record<string, Partial<ModelRate>> {
    return cfg().get<Record<string, Partial<ModelRate>>>('modelRates', {});
  },
  statusBarEnabled(): boolean {
    return cfg().get<boolean>('statusBar.enabled', true);
  },
  githubApiBaseUrl(): string {
    return cfg()
      .get<string>('githubApiBaseUrl', 'https://api.github.com')
      .replace(/\/+$/, '');
  },
  rateCardUrl(): string {
    return cfg().get<string>('rateCardUrl', '').trim();
  },
  rateCardAutoUpdate(): boolean {
    return cfg().get<boolean>('rateCardAutoUpdate', true);
  },
  expensiveModels(): string[] {
    return cfg().get<string[]>('expensiveModels', [
      'opus',
      'gpt-5.5',
      'gpt-5.4',
      'gemini-3.1-pro'
    ]);
  },
  coachSavingsMultipliers(): {
    cacheAdoptionRate: number;
    modelDownshiftPercentage: number;
    modelSavingsTier: number;
  } {
    return cfg().get('coach.savingsMultipliers', {
      cacheAdoptionRate: 0.4,
      modelDownshiftPercentage: 0.3,
      modelSavingsTier: 0.7
    });
  },
  onChange(listener: () => void): vscode.Disposable {
    return vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(SECTION)) listener();
    });
  }
};
