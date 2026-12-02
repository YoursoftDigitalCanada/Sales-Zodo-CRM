import { CopilotAccess } from './copilot-permission.guard';
import { CopilotResponse } from './copilot-intelligence.service';
import { parseDiscoveryIntent } from './discovery-candidates';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';

/** Explicit external discovery is deterministic until a source adapter exists. */
export function handleDiscoveryIntent(message: string, access: CopilotAccess): CopilotResponse | null {
  let intent;
  try { intent = parseDiscoveryIntent(message); }
  catch (error) { throw new BadRequestError(error instanceof Error ? error.message : String(error), ErrorCodes.VALIDATION_FAILED); }
  if (intent.kind === 'none') return null;
  access.require('leads', 'view');
  const answer = intent.kind === 'clarify' ? intent.question
    : 'Business discovery is not available yet. No external search was run and no leads were created.';
  return { answer, suggestedActions: [], suggestedFollowUps: [] };
}
