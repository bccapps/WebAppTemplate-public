import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
import { useKit } from '../context.js';
import { PlanView } from '../render/PlanView.js';
const NO_PRESS = { busyKey: null, error: null, press: () => undefined, release: () => undefined };
const HERE = { here: true, on: [] };
/**
 * A notice with its plan. The category is named (not a colour alone) and a `critical` notice is announced at once; the
 * link of a notice opens through the `openLink` port. A notice has no action: the kit emits nothing for it.
 */
export function NoticeView({ notice, plan }) {
    const { t } = useKit();
    const critical = notice.priority === 'critical';
    const env = { plan, answerable: HERE, press: NO_PRESS, disabled: true, typed: false };
    return (_jsxs("div", { className: "vcc-notice", role: critical ? 'alert' : 'note', "data-vcc-category": notice.category, "data-vcc-priority": critical ? 'critical' : 'normal', children: [_jsxs("p", { className: "vcc-notice__label", children: [t(`conv.notice.${notice.category}`), critical ? _jsxs("span", { className: "vcc-notice__critical", children: [" ", t('conv.notice.critical')] }) : null] }), _jsx(PlanView, { env: env })] }));
}
