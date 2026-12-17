"""Add contact presence hooks to the pinned bridge sources without modifying the checkout."""
import json
from pathlib import Path

HOOKS = {
    "telegram": {
        "client.go": [("type TelegramClient struct {","contactPresence contactPresence"), ("func (tc *TelegramClient) Disconnect() {","tc.contactPresence.reset()")],
        "connector.go": [("func (tc *TelegramConnector) Start(ctx context.Context) error {","registerContactPresence(tc.Bridge)")],
        "handletelegram.go": [("case *tg.UpdateUserStatus:", "tc.observeContactPresence(update)")],
    },
    "slack": {
        "client.go": [("type SlackClient struct {","contactPresence contactPresence"), ("func (s *SlackClient) Disconnect() {","s.contactPresence.reset()")],
        "connector.go": [("func (s *SlackConnector) Start(ctx context.Context) error {","registerContactPresence(s.br)")],
    },
    "whatsapp": {
        "client.go": [("type WhatsAppClient struct {", "contactPresence contactPresence")],
        "connector.go": [("func (wa *WhatsAppConnector) Start(ctx context.Context) error {", "registerContactPresence(wa.Bridge)")],
        "handlewhatsapp.go": [
            ("switch evt := rawEvt.(type) {\n\tcase *events.Blocklist:", None),
            ("case *events.Disconnected:", "wa.contactPresence.reset()"),
        ],
    },
    "discord": {
        "client.go": [
            ("type DiscordClient struct {", "contactPresence contactPresence"),
            ("d.userCache.UpdateWithReady(ready)", "d.contactPresence.reset()\n for _, p := range ready.Presences { d.observeContactPresence(p) }"),
        ],
        "handlediscord.go": [("func (d *DiscordClient) handlePresenceUpdate(ctx context.Context, evt *discordgo.PresenceUpdate) {", "d.observeContactPresence(&evt.Presence)")],
        "provisioning.go": [("r.HandleFunc(\"GET /v1/ping\", p.legacyPing)", "registerContactPresence(d.Bridge)")],
    },
}

def build_flags(key, source, temp):
    if key not in HOOKS:
        return []
    package = source / "pkg" / "connector"
    files = {}
    for name, edits in HOOKS[key].items():
        original = package / name
        text = original.read_text("utf-8")
        for anchor, addition in edits:
            if text.count(anchor) != 1:
                raise ValueError(f"Review the {key} presence hook in {name} before updating the bridge.")
            if addition is None:
                replacement = anchor.replace("case *events.Blocklist:", "case *events.Presence:\n wa.observeContactPresence(ctx, evt)\n case *events.Blocklist:")
            else:
                replacement = anchor + "\n\t" + addition
            text = text.replace(anchor, replacement)
        output = temp / name
        output.write_text(text, encoding="utf-8")
        files[str(original)] = str(output)
    for name in ("common", key):
        files[str(package / f"contact_presence_{name}.go")] = str(Path(__file__).with_name("presence") / (name + ".go"))
    manifest = temp / "overlay.json"
    manifest.write_text(json.dumps({"Replace": files}), encoding="utf-8")
    return ["-overlay", str(manifest)]
