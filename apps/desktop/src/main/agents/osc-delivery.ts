/** Agents that have received ≥1 OSC-777 signal through the PTY. When the OSC
 *  path is alive for an agent it owns signal delivery — file-based hook events
 *  are skipped so the same lifecycle signal is never applied twice. */
export const oscDeliveredAgents = new Set<string>();
/** Sessions whose hooks also send the turn start over OSC (hooks files from T251 on). The file
 *  stays the backup per session until the first OSC start, not per turn */
export const oscTurnStartAgents = new Set<string>();

export function forgetOscState(agentId: string): void {
  oscDeliveredAgents.delete(agentId);
  oscTurnStartAgents.delete(agentId);
}
