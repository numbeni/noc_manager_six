/**
 * In-memory monitoring engine state.
 *  - Pause / resume flag
 *  - Sweep cancel signal (so a running sweep stops mid-way when paused)
 *  - Live "what is the engine doing right now" snapshot
 * No DB required — resets on server restart (intentional).
 */

let _paused = false;
let _pausedAt: Date | null = null;
let _resumedAt: Date | null = null;

/** Set to true when monitoring is paused mid-sweep — workers check this. */
let _sweepCancelRequested = false;

let _currentSiteId: number | null = null;
let _currentSiteName: string | null = null;
let _currentStep: string | null = null;
let _currentStartedAt: Date | null = null;

let _lastSweepStartedAt: Date | null = null;
let _lastSweepCompletedAt: Date | null = null;
let _lastSweepDurationMs: number | null = null;
let _lastSweepCheckedCount = 0;

export function isMonitoringPaused(): boolean {
  return _paused;
}

export function pauseMonitoring(): void {
  _paused = true;
  _pausedAt = new Date();
  _sweepCancelRequested = true; // immediately signal any running sweep to abort
}

export function resumeMonitoring(): void {
  _paused = false;
  _resumedAt = new Date();
  _sweepCancelRequested = false;
}

/** Signal the currently-running sweep (if any) to stop after the current site. */
export function requestSweepCancel(): void {
  _sweepCancelRequested = true;
}

/** Clear the cancel signal — called at the START of each sweep so stale flags don't carry over. */
export function clearSweepCancel(): void {
  _sweepCancelRequested = false;
}

/** Workers call this before picking the next site. */
export function isSweepCancelRequested(): boolean {
  return _sweepCancelRequested;
}

export function markSweepStarted(): void {
  _lastSweepStartedAt = new Date();
  _lastSweepCompletedAt = null;
  _lastSweepDurationMs = null;
  _lastSweepCheckedCount = 0;
}

export function markSweepCompleted(checkedCount: number): void {
  _lastSweepCompletedAt = new Date();
  _lastSweepCheckedCount = checkedCount;
  _lastSweepDurationMs = _lastSweepStartedAt
    ? _lastSweepCompletedAt.getTime() - _lastSweepStartedAt.getTime()
    : null;
  _currentSiteId = null;
  _currentSiteName = null;
  _currentStep = null;
  _currentStartedAt = null;
}

export function setCurrentTarget(siteId: number, siteName: string, step: string): void {
  _currentSiteId = siteId;
  _currentSiteName = siteName;
  _currentStep = step;
  _currentStartedAt = new Date();
}

export function clearCurrentTarget(): void {
  _currentSiteId = null;
  _currentSiteName = null;
  _currentStep = null;
  _currentStartedAt = null;
}

export interface LiveMonitorState {
  paused: boolean;
  running: boolean;
  pausedAt: string | null;
  resumedAt: string | null;
  currentSiteId: number | null;
  currentSiteName: string | null;
  currentStep: string | null;
  currentStartedAt: string | null;
  lastSweepStartedAt: string | null;
  lastSweepCompletedAt: string | null;
  lastSweepDurationMs: number | null;
  lastSweepCheckedCount: number;
}

export function getMonitoringState(): LiveMonitorState {
  return {
    paused: _paused,
    running: !_paused,
    pausedAt: _pausedAt?.toISOString() ?? null,
    resumedAt: _resumedAt?.toISOString() ?? null,
    currentSiteId: _currentSiteId,
    currentSiteName: _currentSiteName,
    currentStep: _currentStep,
    currentStartedAt: _currentStartedAt?.toISOString() ?? null,
    lastSweepStartedAt: _lastSweepStartedAt?.toISOString() ?? null,
    lastSweepCompletedAt: _lastSweepCompletedAt?.toISOString() ?? null,
    lastSweepDurationMs: _lastSweepDurationMs,
    lastSweepCheckedCount: _lastSweepCheckedCount,
  };
}
