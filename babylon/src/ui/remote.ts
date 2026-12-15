// lib/app/remote_config.dart on the web: the copy saved last time at once, a fresh one in the background.
// A plain GET of a static file (olin.now sends Access-Control-Allow-Origin: *), nothing is sent about the
// player. Offline and with nothing saved, the built-in seasons apply.
import { RemoteConfig } from '../rules/season';

const KEY = 'puff.remoteConfig.v1';

function saved(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export class RemoteConfigLoader {
  config: RemoteConfig = RemoteConfig.parse(saved());

  constructor(private readonly onChange: (c: RemoteConfig) => void) {}

  async refresh(url = RemoteConfig.URL): Promise<void> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 8000);
    try {
      const res = await fetch(url, { signal: abort.signal, cache: 'no-cache', credentials: 'omit' });
      if (!res.ok) return;
      const body = await res.text();
      if (!body.trimStart().startsWith('{')) return;
      try {
        localStorage.setItem(KEY, body);
      } catch {
        // private mode: this visit only
      }
      this.config = RemoteConfig.parse(body);
      this.onChange(this.config);
    } catch {
      // offline or blocked: keep what we have
    } finally {
      clearTimeout(timer);
    }
  }
}
