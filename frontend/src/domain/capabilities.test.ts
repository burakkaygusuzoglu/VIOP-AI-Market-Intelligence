import { describe, expect, it } from 'vitest';
import {
  CAPABILITIES,
  CATEGORY_ORDER,
  capabilitiesFor,
  analysisIsAvailable,
  capability,
  isLive,
  presentCapabilities,
  requiresConfiguration,
  type DeploymentMode,
  type RuntimeFlags,
} from './capabilities';
import { MESSAGES } from '../i18n/catalog';

/**
 * The capability matrix is a claim about the running backend.
 *
 * These tests cannot verify that claim - only a request to a live server could
 * - so they lock the properties that keep the claim *checkable*: no duplicate
 * ids, no state without evidence, no feature presented as available unless the
 * deployment answer says so, and every feature named in both languages.
 */

const OFF: RuntimeFlags = {
  live_simulation: false,
  shadow_mode: false,
  vision: false,
  synthesis: false,
};
const ON: RuntimeFlags = {
  live_simulation: true,
  shadow_mode: true,
  vision: true,
  synthesis: true,
};

function categoryOf(mode: DeploymentMode, runtime: RuntimeFlags | undefined, id: string) {
  return presentCapabilities(mode, runtime).find((item) => item.id === id)?.category;
}

describe('shape', () => {
  it('has unique ids', () => {
    const ids = CAPABILITIES.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every capability a label, a reason and a name and description in both languages', () => {
    for (const item of CAPABILITIES) {
      expect(item.label.trim(), item.id).not.toBe('');
      expect(item.detail.trim().length, item.id).toBeGreaterThan(20);
      for (const locale of ['en', 'tr'] as const) {
        const entry = (
          MESSAGES[locale].capabilities.items as Record<
            string,
            { name: string; description: string }
          >
        )[item.id];
        expect(entry?.name.trim(), `${locale} ${item.id}`).toBeTruthy();
        expect(entry?.description.trim().length, `${locale} ${item.id}`).toBeGreaterThan(20);
      }
    }
  });

  it('keeps development history and configuration names out of the engineering notes', () => {
    for (const item of CAPABILITIES) {
      expect(item.detail, item.id).not.toMatch(
        /Phase \d|master specification|LIVE_SIMULATION_ENABLED/,
      );
    }
  });

  it('resolves a known id and returns undefined for an unknown one', () => {
    expect(capability('health')?.state).toBe('AVAILABLE_NOW');
    expect(capability('teleportation')).toBeUndefined();
  });
});

describe('states are backed by an endpoint or the absence of one', () => {
  it('gives every HTTP-surfaced state an endpoint', () => {
    for (const item of CAPABILITIES) {
      if (
        item.state === 'AVAILABLE_NOW' ||
        item.state === 'ENDPOINT_NOT_WIRED' ||
        item.state === 'REQUIRES_CONFIGURATION'
      ) {
        expect(item.endpoint, item.id).toMatch(/^(GET|POST|PATCH|DELETE) \//);
      }
    }
  });

  it('gives no endpoint to a capability that is not on the HTTP surface', () => {
    for (const item of CAPABILITIES) {
      if (item.state === 'APPLICATION_ONLY' || item.state === 'NOT_IMPLEMENTED') {
        expect(item.endpoint, item.id).toBeNull();
      }
    }
  });
});

describe('isLive reads the static development state', () => {
  it('is true only for AVAILABLE_NOW', () => {
    for (const item of CAPABILITIES) {
      expect(isLive(item.id), item.id).toBe(item.state === 'AVAILABLE_NOW');
    }
  });

  it('is false for an unknown capability rather than throwing', () => {
    expect(isLive('teleportation')).toBe(false);
  });

  it('does not treat a configuration-gated route as live', () => {
    expect(capability('screenshot-analysis')?.state).toBe('REQUIRES_CONFIGURATION');
    expect(isLive('screenshot-analysis')).toBe(false);
    expect(requiresConfiguration('screenshot-analysis')).toBe(true);
  });

  it('never marks a money feature live in the static registry', () => {
    for (const id of ['paper-trading', 'backtesting', 'strategy-validation']) {
      expect(isLive(id), id).toBe(false);
      expect(capability(id)?.gate, id).toBe('contract-info');
    }
  });
});

describe('analysis availability', () => {
  it('is true now that the analysis endpoint exists', () => {
    expect(analysisIsAvailable()).toBe(true);
    expect(capability('deterministic-analysis')?.endpoint).toBe('POST /api/analysis');
  });

  it('treats synthesis as an optional step of that flow, not its own endpoint', () => {
    expect(capability('synthesis')?.state).toBe('REQUIRES_CONFIGURATION');
    expect(capability('synthesis')?.endpoint).toBe('POST /api/analysis');
    expect(isLive('synthesis')).toBe(false);
  });

  it('still promises no persistence', () => {
    for (const id of ['persisted-analysis', 'historical-analysis', 'live-analysis']) {
      expect(capability(id)?.state, id).toBe('NOT_IMPLEMENTED');
    }
  });
});

describe('presentation: derived from the deployment answer', () => {
  it('fails closed: an unconfirmed deployment presents nothing as available', () => {
    for (const runtime of [undefined, OFF, ON]) {
      const presented = presentCapabilities('UNKNOWN', runtime);
      for (const item of presented) {
        expect(['UNKNOWN', 'OUTSIDE_RELEASE'], item.id).toContain(item.category);
        expect(item.category, item.id).not.toBe('AVAILABLE');
        expect(item.category, item.id).not.toBe('DEMO_ONLY');
      }
      expect(presented.some((item) => item.category === 'UNKNOWN')).toBe(true);
    }
  });

  it('normal: money features need verified contract information', () => {
    for (const id of ['paper-trading', 'backtesting', 'strategy-validation']) {
      expect(categoryOf('NORMAL', ON, id), id).toBe('NEEDS_VERIFIED_INFO');
    }
  });

  it('demo: money features work on synthetic instruments only, never as plain "available"', () => {
    for (const id of ['paper-trading', 'backtesting', 'strategy-validation']) {
      expect(categoryOf('RESEARCH_DEMO', ON, id), id).toBe('DEMO_ONLY');
    }
  });

  it('optional runtime features follow the runtime flags, and are off when the flags are absent', () => {
    for (const id of ['simulated-live-stream', 'shadow-mode', 'screenshot-analysis', 'synthesis']) {
      expect(categoryOf('NORMAL', undefined, id), id).toBe('OPTIONAL_SETUP');
      expect(categoryOf('NORMAL', OFF, id), id).toBe('OPTIONAL_SETUP');
      expect(categoryOf('NORMAL', ON, id), id).toBe('AVAILABLE');
      expect(categoryOf('RESEARCH_DEMO', ON, id), id).toBe('AVAILABLE');
    }
  });

  it('never calls an AI feature that is configured "not configured"', () => {
    const configured = { ...OFF, vision: true, synthesis: true };
    expect(categoryOf('NORMAL', configured, 'screenshot-analysis')).toBe('AVAILABLE');
    expect(categoryOf('NORMAL', configured, 'synthesis')).toBe('AVAILABLE');
  });

  it('keeps unimplemented features outside this release in every deployment', () => {
    for (const mode of ['NORMAL', 'RESEARCH_DEMO', 'UNKNOWN'] as const) {
      for (const id of [
        'persisted-analysis',
        'historical-analysis',
        'live-analysis',
        'watchlist',
      ]) {
        expect(categoryOf(mode, ON, id), `${mode} ${id}`).toBe('OUTSIDE_RELEASE');
      }
    }
  });

  it('presents ungated working features as available in a confirmed deployment', () => {
    for (const mode of ['NORMAL', 'RESEARCH_DEMO'] as const) {
      for (const id of ['deterministic-analysis', 'market-replay', 'source-status']) {
        expect(categoryOf(mode, OFF, id), `${mode} ${id}`).toBe('AVAILABLE');
      }
    }
  });

  it('orders every category it can produce', () => {
    for (const mode of ['NORMAL', 'RESEARCH_DEMO', 'UNKNOWN'] as const) {
      for (const item of presentCapabilities(mode, OFF)) {
        expect(CATEGORY_ORDER).toContain(item.category);
      }
    }
  });
});

describe('the engineering registry per deployment', () => {
  it('marks runtime-gated features configured only when the backend reports them', () => {
    const off = capabilitiesFor(false);
    expect(off.find((item) => item.id === 'simulated-live-stream')?.state).toBe(
      'REQUIRES_CONFIGURATION',
    );
    expect(off.find((item) => item.id === 'screenshot-analysis')?.state).toBe(
      'REQUIRES_CONFIGURATION',
    );
    const on = capabilitiesFor(false, ON);
    expect(on.find((item) => item.id === 'simulated-live-stream')?.state).toBe('AVAILABLE_NOW');
    expect(on.find((item) => item.id === 'synthesis')?.state).toBe('AVAILABLE_NOW');
  });

  it('describes normal paper trading as refused, with execution disabled', () => {
    const paper = capabilitiesFor(false).find((item) => item.id === 'paper-trading');
    expect(paper?.state).toBe('ENDPOINT_NOT_WIRED');
    expect(paper?.detail).toMatch(/refuses every new paper position/);
    expect(paper?.detail).toMatch(/order execution is permanently disabled/);
  });

  it('describes demo paper trading honestly: working, synthetic, never verified', () => {
    const paper = capabilitiesFor(true).find((item) => item.id === 'paper-trading');
    expect(paper?.state).toBe('AVAILABLE_NOW');
    expect(paper?.detail).toMatch(/TEST_FIXTURE/);
    expect(paper?.detail).not.toMatch(/refuses every new paper position/);
    expect(paper?.detail).not.toMatch(/\bverified\b/i);
  });
});
