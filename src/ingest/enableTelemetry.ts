import * as vscode from 'vscode';

/**
 * Point Copilot Chat's OpenTelemetry exporter at our local receiver and turn
 * span export on. These are user-level settings; Copilot Chat must be reloaded
 * for the exporter to pick them up.
 */
export async function enableTelemetry(port: number): Promise<void> {
  const endpoint = `http://127.0.0.1:${port}`;
  const cfg = vscode.workspace.getConfiguration();
  const target = vscode.ConfigurationTarget.Global;

  try {
    await cfg.update('github.copilot.chat.otel.enabled', true, target);
    // Must be otlp-http so Copilot posts to our local HTTP receiver
    // (otlp-grpc / console / file would bypass it entirely).
    await cfg.update('github.copilot.chat.otel.exporterType', 'otlp-http', target);
    await cfg.update('github.copilot.chat.otel.otlpEndpoint', endpoint, target);
    // Local SQLite span db enables backfill / works even if the receiver is down.
    await cfg.update('github.copilot.chat.otel.dbSpanExporter.enabled', true, target);
  } catch (err) {
    vscode.window.showWarningMessage(
      `Copilot Tracker: couldn't write telemetry settings automatically (${(err as Error).message}). ` +
        `Set github.copilot.chat.otel.enabled = true and otlpEndpoint = ${endpoint} manually.`
    );
    return;
  }

  const choice = await vscode.window.showInformationMessage(
    `Copilot telemetry enabled → ${endpoint}. Reload the window so Copilot Chat starts exporting usage.`,
    'Reload Window',
    'Later'
  );
  if (choice === 'Reload Window') {
    await vscode.commands.executeCommand('workbench.action.reloadWindow');
  }
}

/**
 * Enable Copilot OTel content capture so spans carry tool definitions, system
 * instructions, and messages — letting the tracker MEASURE prompt composition.
 * Content is processed locally by the extension and never leaves the machine.
 */
export async function enableDeepMode(): Promise<void> {
  const choice = await vscode.window.showWarningMessage(
    'Deep mode turns on Copilot prompt-content capture (tool definitions, system prompt, ' +
      'and messages) so the tracker can measure exactly what fills your context window. ' +
      'That content is parsed locally by this extension and never leaves your machine, but ' +
      'it will be present in the local OTel spans. Enable?',
    { modal: true },
    'Enable deep mode'
  );
  if (choice !== 'Enable deep mode') return;

  const cfg = vscode.workspace.getConfiguration();
  try {
    await cfg.update(
      'github.copilot.chat.otel.captureContent',
      true,
      vscode.ConfigurationTarget.Global
    );
  } catch (err) {
    vscode.window.showWarningMessage(
      `Copilot Tracker: couldn't set github.copilot.chat.otel.captureContent (${(err as Error).message}). ` +
        `Set it to true manually.`
    );
    return;
  }

  const reload = await vscode.window.showInformationMessage(
    'Deep mode enabled. Reload the window so Copilot starts capturing content.',
    'Reload Window',
    'Later'
  );
  if (reload === 'Reload Window') {
    await vscode.commands.executeCommand('workbench.action.reloadWindow');
  }
}

/** True if Copilot is already exporting to our endpoint. */
export function isTelemetryConfigured(port: number): boolean {
  const cfg = vscode.workspace.getConfiguration();
  const enabled = cfg.get<boolean>('github.copilot.chat.otel.enabled') === true;
  const endpoint = cfg.get<string>('github.copilot.chat.otel.otlpEndpoint') ?? '';
  return enabled && endpoint.includes(`:${port}`);
}
