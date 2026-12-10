import type { JunctionSignalPhase } from '../../shared/types.js';

export interface SafetyInterlockPlan {
  corridorDirection: string;
  conflictingMovementsCleared: string[];
  minAmberSeconds: number;
  allRedInterlockSeconds: number;
  pedestrianClearanceRequired: boolean;
  pedestrianClearanceSeconds: number;
  failSafeRevertSeconds: number;
  hardwareControlEnabled: boolean;
  summary: string;
  steps: Array<{
    phase: JunctionSignalPhase;
    durationSeconds: number;
    description: string;
  }>;
}

/**
 * Generates a deterministic, conflict-aware signal preemption plan.
 * Never sets opposing movements green simultaneously; enforces amber,
 * all-red interlock, pedestrian clearance, and fail-safe reversion.
 */
export function buildSafeSignalInterlockPlan(
  corridorDirection: string,
  connectionMode: 'simulated' | 'hardware'
): SafetyInterlockPlan {
  const isNorthSouth =
    corridorDirection.includes('North') || corridorDirection.includes('South');
  const conflictingMovementsCleared = isNorthSouth
    ? ['Eastbound Through/Right', 'Westbound Through/Right', 'Crosswalk North-South']
    : ['Northbound Through/Right', 'Southbound Through/Right', 'Crosswalk East-West'];

  const minAmberSeconds = 3;
  const allRedInterlockSeconds = 2;
  const pedestrianClearanceSeconds = 4;
  const failSafeRevertSeconds = 45;

  // Physical signal actuation requires certified traffic-controller hardware integration
  const hardwareControlEnabled = false;

  const summary =
    `Conflict check: hold ${conflictingMovementsCleared.join(', ')} -> ` +
    `${minAmberSeconds}s Amber -> ${allRedInterlockSeconds}s All-Red Interlock -> ` +
    `${pedestrianClearanceSeconds}s Ped Clearance -> Corridor Advisory (${connectionMode.toUpperCase()}; fail-safe ${failSafeRevertSeconds}s)`;

  return {
    corridorDirection,
    conflictingMovementsCleared,
    minAmberSeconds,
    allRedInterlockSeconds,
    pedestrianClearanceRequired: true,
    pedestrianClearanceSeconds,
    failSafeRevertSeconds,
    hardwareControlEnabled,
    summary,
    steps: [
      {
        phase: 'CLEARANCE_AMBER',
        durationSeconds: minAmberSeconds,
        description: `Transition conflicting phases (${conflictingMovementsCleared[0]}, ${conflictingMovementsCleared[1]}) to AMBER.`,
      },
      {
        phase: 'ALL_RED_INTERLOCK',
        durationSeconds: allRedInterlockSeconds,
        description: 'Enforce mandatory all-red intersection clearance interval before phase change.',
      },
      {
        phase: 'PEDESTRIAN_CLEARANCE',
        durationSeconds: pedestrianClearanceSeconds,
        description: 'Complete active pedestrian "Don\'t Walk" clearance countdown without abrupt truncation.',
      },
      {
        phase: 'PREEMPT_CORRIDOR_ADVISORY',
        durationSeconds: failSafeRevertSeconds,
        description:
          'Issue emergency corridor priority advisory (physical relays remain locked until authorized traffic-controller approval).',
      },
      {
        phase: 'FAIL_SAFE_FIXED',
        durationSeconds: 0,
        description: `Auto-revert to normal fixed-time cycle if clearance timeout (${failSafeRevertSeconds}s) or heartbeat loss occurs.`,
      },
    ],
  };
}
