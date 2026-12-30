import { div } from "gpui-kit";
import { agents, checking, closeOverlay, props } from "herdr";
import Toast from "./toast.js"; // install.sh copies it from Herdr's toast mod

// Herdr's own notifications, except those for agents, which the notifications bar lists. One for a
// helper without a tab of its own still shows, since the bar leaves those out.
export default class FleetToast extends Toast {
  init(p, cx) {
    super.init?.(p, cx);
    const { name, args } = props()?.action ?? {};
    this.listed = name === "agent.focus" && agents().some((a) => a.address === args?.terminal);
    if (this.listed && !checking()) closeOverlay(props().overlay);
  }

  render(cx) { return this.listed ? div() : super.render(cx); }
}
