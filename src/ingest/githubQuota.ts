import * as vscode from 'vscode';
import * as https from 'https';
import type { QuotaSnapshot } from '../types';

const TOKEN_KEY = 'copilotTracker.pat';

function httpGetJson(
  url: string,
  token: string
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'User-Agent': 'copilot-usage-tracker'
        }
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c as Buffer));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let body: any = undefined;
          try {
            body = text ? JSON.parse(text) : undefined;
          } catch {
            body = text;
          }
          resolve({ status: res.statusCode ?? 0, body });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

/**
 * Best-effort GitHub Copilot quota fetch. Tries the user's stored PAT first,
 * then the built-in VS Code GitHub session. The internal endpoint shape can
 * change, so this is defensive and returns undefined on any problem.
 */
export class GitHubQuota {
  constructor(
    private readonly secrets: vscode.SecretStorage,
    private readonly baseUrl: () => string = () => 'https://api.github.com'
  ) {}

  async setToken(token: string | undefined): Promise<void> {
    if (token) await this.secrets.store(TOKEN_KEY, token);
    else await this.secrets.delete(TOKEN_KEY);
  }

  private async resolveToken(): Promise<string | undefined> {
    const pat = await this.secrets.get(TOKEN_KEY);
    if (pat) return pat;
    try {
      const session = await vscode.authentication.getSession('github', ['read:user'], {
        createIfNone: false,
        silent: true
      });
      return session?.accessToken;
    } catch {
      return undefined;
    }
  }

  async fetch(): Promise<QuotaSnapshot | undefined> {
    const token = await this.resolveToken();
    if (!token) return undefined;

    try {
      const { status, body } = await httpGetJson(
        `${this.baseUrl()}/copilot_internal/user`,
        token
      );
      if (status !== 200 || !body || typeof body !== 'object') return undefined;
      return this.parse(body);
    } catch {
      return undefined;
    }
  }

  /** Map a variety of possible response shapes into our snapshot. */
  private parse(body: any): QuotaSnapshot | undefined {
    const now = Date.now();

    // Newer premium-request / credits shapes.
    const pr =
      body.quota_snapshots?.premium_interactions ??
      body.premium_requests ??
      body.copilot_plan_usage ??
      undefined;

    if (pr && typeof pr === 'object') {
      const used = Number(pr.used ?? pr.remaining_inverse ?? 0);
      const limit = Number(pr.entitlement ?? pr.limit ?? pr.quota ?? 0);
      return {
        used: Number.isFinite(used) ? used : 0,
        limit: Number.isFinite(limit) ? limit : 0,
        resetDate: pr.reset_date ?? body.quota_reset_date,
        label: body.copilot_plan ?? body.plan,
        fetchedAt: now
      };
    }

    if (body.copilot_plan || body.plan) {
      return { used: 0, limit: 0, label: body.copilot_plan ?? body.plan, fetchedAt: now };
    }
    return undefined;
  }
}
