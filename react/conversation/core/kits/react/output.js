const CODE = /^[A-Za-z0-9_.:-]{1,64}$/;
let counter = 0;
/** A code the host returned, kept only if it has the contract's shape; anything else is shown as `unknown`. */
export function safeCode(code) {
    return typeof code === 'string' && CODE.test(code) ? code : 'unknown';
}
function newSendId(ports) {
    counter += 1;
    return ports.sendId?.() ?? `vcc-${ports.clock.now().toString(36)}-${counter}`;
}
function trace(ports, tag, fields) {
    try {
        ports.trace?.(tag, fields);
    }
    catch {
        // A failing trace never changes what a person sees.
    }
}
async function dispatchSafely(ports, output) {
    try {
        const result = await ports.dispatch(output);
        return result.ok ? { ok: true } : { ok: false, code: safeCode(result.code) };
    }
    catch {
        return { ok: false, code: 'DISPATCH_FAILED' };
    }
}
/**
 * The one way out (contract §2.2): wraps a contract input with its send id and hands it to the host. Only ids go to the
 * trace (R11): the input type, the send id, the conversation id, the host's code: never a text or a typed value. A `group` (the
 * files of a grouped send, `FilesPort.grouped`) rides on the same output; the trace only counts them.
 */
export async function sendInput(ports, input, conversationId, group) {
    const sendId = newSendId(ports);
    const ids = {
        kind: input.type,
        sendId,
        ...(conversationId === undefined ? {} : { conversationId }),
        ...(group === undefined ? {} : { files: group.attachments.length }),
    };
    trace(ports, 'conv.kit.output', ids);
    const result = await dispatchSafely(ports, group === undefined ? { input, sendId } : { input, sendId, group });
    trace(ports, 'conv.kit.outcome', { ...ids, ok: result.ok, ...(result.ok ? {} : { code: result.code }) });
    return result;
}
/** Hands a focus (the person engaged with the conversation) to the host. */
export async function sendFocus(ports, target) {
    const output = { focus: target === undefined ? {} : { target } };
    trace(ports, 'conv.kit.focus', {});
    return dispatchSafely(ports, output);
}
