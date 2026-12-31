import { div, svg } from "gpui-kit";
import { Input, InputState, h_flex, v_flex } from "gpui-base";
import { closeOverlay, openOverlay, props, shared } from "herdr";
import { signIn } from "./mattermost.js";

const FIELDS = [
  { key: "server", label: "Server", hint: "https://chat.example.org" },
  { key: "login", label: "Username or email" },
  { key: "password", label: "Password", secret: true },
  { key: "code", label: "Two-factor code", hint: "if you use one" },
];
const HEIGHT = 340;

export const openSignIn = () => openOverlay({ mod: "fleet", kind: "dialog", width: 380, height: HEIGHT, props: { signin: true } });

// The window that signs in to Mattermost. Nothing typed here is kept but the server and the username.
export class SignIn {
  constructor(cx) {
    const saved = shared("fleet.mattermost") ?? {};
    const values = { server: saved.url ?? "", login: saved.login ?? "" };
    this.inputs = FIELDS.map(({ key, hint, secret }, i) => {
      const input = InputState.new({ placeholder: hint ?? "", value: values[key] ?? "" });
      if (secret) input.set_masked(true);
      input.on("focus", (_e, cx) => { this.at = i; cx.notify(); });
      input.on("submit", (_e, cx) => this.submit(cx));
      return input;
    });
    this.at = Math.max(0, this.inputs.findIndex((input) => !input.value()));
    cx.timer.after(50, () => this.inputs[this.at].focus());
  }

  submit(cx) {
    if (this.busy) return;
    const [server, login, password, code] = this.inputs.map((input) => input.value());
    const missing = [server, login, password].findIndex((value) => !value.trim());
    if (missing >= 0) { this.inputs[missing].focus(); return; }
    this.busy = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      this.error = await signIn(server, login, password, code).catch((e) => String(e?.message ?? e));
      this.busy = false;
      if (!this.error) { closeOverlay(props().overlay); return; }
      this.inputs[3].set_value("");
      cx.notify();
    });
  }

  key(e, cx) {
    if (e.key !== "tab") return;
    cx.stop_propagation();
    this.inputs[(this.at + (e.modifiers?.shift ? FIELDS.length - 1 : 1)) % FIELDS.length].focus();
  }

  render(t) {
    return v_flex().id("mattermost-sign-in").size_full().p(18).gap(12).bg(t.popover).text_color(t.foreground).text_size(12.5).on_key_down((e, cx) => this.key(e, cx))
      .child(h_flex().gap(8).items_center().child(svg("mods/fleet/mattermost.svg").size(16).text_color(t.accent)).child(div().text_size(14).font_semibold().child("Sign in to Mattermost")))
      .children(FIELDS.map(({ key, label }, i) => h_flex().gap(10).items_center()
        .child(div().w(116).flex_none().text_color(t.muted).child(label))
        .child(Input.new(this.inputs[i]).id(`sign-in-${key}`).flex_1().h(30).px(9).items_center().rounded(6).border_1().border_color(this.at === i ? t.accent : t.input).bg(t.background).text_color(t.foreground))))
      .child(div().flex_1().min_h(0).text_size(11.5).text_color(this.error ? t.blocked : t.dim)
        .child(this.error ?? "Your password goes only to this server and isn't saved. The session it gives is kept in your keychain."))
      .child(h_flex().justify_end().child(h_flex().id("sign-in").h(28).px(14).items_center().rounded(6).bg(t.accent).text_color(t.background).font_medium().cursor_pointer().hover((s) => s.opacity(0.9))
        .on_click((_e, cx) => this.submit(cx)).child(this.busy ? "Signing in…" : "Sign in")));
  }
}
