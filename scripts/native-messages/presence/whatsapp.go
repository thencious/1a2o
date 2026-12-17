package connector

import (
	"context"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	"regexp"
	"time"
)

var contactJID = regexp.MustCompile(`^[0-9]+@(s\.whatsapp\.net|lid)$`)

func (wa *WhatsAppClient) contactStatuses(ids []string) map[string]string {
	if wa.Client == nil || !wa.Client.IsConnected() {
		return map[string]string{}
	}
	valid := make([]string, 0, len(ids))
	for _, id := range ids {
		if contactJID.MatchString(id) && id != wa.JID.ToNonAD().String() && id != wa.LID.ToNonAD().String() {
			valid = append(valid, id)
		}
	}
	out, next := wa.contactPresence.read(valid, true)
	if next != "" {
		jid, _ := types.ParseJID(next)
		go func() {
			ctx, cancel := context.WithTimeout(wa.Main.Bridge.BackgroundCtx, 5*time.Second)
			defer cancel()
			if jid.Server == types.HiddenUserServer {
				if pn, err := wa.DeviceStorePN(ctx, jid); err == nil && !pn.IsEmpty() {
					jid = pn
				}
			}
			wa.Client.SubscribePresence(ctx, jid)
		}()
	}
	return out
}

func (wa *WhatsAppClient) DeviceStorePN(ctx context.Context, jid types.JID) (types.JID, error) {
	return wa.Main.DeviceStore.LIDMap.GetPNForLID(ctx, jid)
}

func (wa *WhatsAppClient) observeContactPresence(ctx context.Context, evt *events.Presence) {
	jid := evt.From.ToNonAD()
	status := "online"
	if evt.Unavailable {
		status = "offline"
	}
	wa.contactPresence.update(jid.String(), status, 3*time.Minute)
	var alias types.JID
	if jid.Server == types.HiddenUserServer {
		alias, _ = wa.DeviceStorePN(ctx, jid)
	} else if jid.Server == types.DefaultUserServer {
		alias, _ = wa.Main.DeviceStore.LIDMap.GetLIDForPN(ctx, jid)
	}
	if !alias.IsEmpty() {
		wa.contactPresence.update(alias.String(), status, 3*time.Minute)
	}
}
