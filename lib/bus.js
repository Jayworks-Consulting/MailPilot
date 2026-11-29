// A tiny event bus: parts of MailPilot announce things that happened (a contact subscribed, an email was opened...),
// and other parts (outgoing webhooks, later) can listen without the sender needing to know about them.
const handlers = [];
export const onEvent = (fn) => { handlers.push(fn); };
export function emit(type, data = {}) {
  for (const h of handlers) { try { h(type, data); } catch (e) { console.error('[event]', type, e.message); } }
}
