package connector

import (
	"github.com/bwmarrin/discordgo"
	"time"
)

func (d *DiscordClient) observeContactPresence(p *discordgo.Presence) {
	if p == nil || p.User == nil || p.User.ID == "" {
		return
	}
	states := map[discordgo.Status]string{"online": "online", "idle": "away", "dnd": "busy", "offline": "offline", "invisible": "offline"}
	if state := states[p.Status]; state != "" {
		d.contactPresence.update(p.User.ID, state, 24*time.Hour)
	}
}

func (d *DiscordClient) contactStatuses(ids []string) map[string]string {
	if !d.gatewayReady.Load() {
		return map[string]string{}
	}
	out, _ := d.contactPresence.read(ids, false)
	return out
}
